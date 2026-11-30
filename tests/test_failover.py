import pytest
from harness.providers.openai_compat import OpenAICompatProvider, OpenAIConfig
from harness.transcript import AssistantMessage, ToolCall, ToolResult, ToolResultsMessage, UserMessage

from heist import failover
from heist.failover import AllSpent, Failover, classify, sign_foreign_calls


class QuotaError(Exception):
    status_code = 429


class NotFound(Exception):
    status_code = 404


class Overloaded(Exception):
    status_code = 503


class BadToolCall(Exception):
    status_code = 400


class BadRequest(Exception):
    status_code = 400


def calls_by(provider_id, extra=None):
    """A conversation in which a model made a tool call and got its result."""
    return [UserMessage("go"),
            AssistantMessage("", [ToolCall("c1", "look", {"q": 1}, extra=extra), ToolCall("c2", "look", {"q": 2})],
                             raw_provider=provider_id),
            ToolResultsMessage([ToolResult("c1", "seen"), ToolResult("c2", "seen")])]


class Fake:
    def __init__(self, id, *outcomes):
        self.id, self.model, self.clearance = id, f"{id}-model", 3
        self.outcomes = list(outcomes)
        self.calls = 0

    def complete(self, system, tools, transcript, on_delta=None):
        self.calls += 1
        out = self.outcomes.pop(0)
        if isinstance(out, Exception):
            raise out
        return out

    def cost(self, usage):
        return 0.0


@pytest.fixture(autouse=True)
def fresh():
    failover.SPENT.clear()
    yield
    failover.SPENT.clear()


def test_classify():
    assert classify(QuotaError("Quota exceeded for GenerateRequestsPerDayPerProjectPerModel-FreeTier")) == "spent"
    assert classify(QuotaError("quota_id: GenerateRequestsPerMinutePerProjectPerModel")) == "minute"
    assert classify(NotFound("models/gemini-x is not found")) == "spent"
    assert classify(ValueError("bad input")) == "other"


def test_switches_on_daily_quota_and_remembers_for_other_members():
    a, b = Fake("a", QuotaError("PerDay quota")), Fake("b", "turn-1", "turn-2")
    switches = []
    f = Failover([a, b], on_switch=lambda old, new, why: switches.append((old, new)))
    assert f.complete("s", [], []) == "turn-1"
    assert f.id == "b" and switches == [("a", "b")]
    # a second member with the same chain starts on b directly
    a2 = Fake("a")
    assert Failover([a2, b]).complete("s", [], []) == "turn-2" and a2.calls == 0


def test_per_minute_limit_waits_then_retries_same_model():
    slept = []
    a = Fake("a", QuotaError("GenerateRequestsPerMinute"), "ok")
    f = Failover([a, Fake("b")], sleep=slept.append, wait_s=1)
    assert f.complete("s", [], []) == "ok" and slept == [1] and f.id == "a"


def test_other_errors_are_raised_and_all_spent_is_clear():
    with pytest.raises(ValueError):
        Failover([Fake("a", ValueError("boom"))]).complete("s", [], [])
    f = Failover([Fake("a", QuotaError("x")), Fake("b", NotFound("gone"))])
    with pytest.raises(AllSpent, match="a \\(a-model\\), b \\(b-model\\)"):
        f.complete("s", [], [])


def test_failover_inside_a_harness_agent():
    from types import SimpleNamespace as NS

    from harness import Agent, ToolRegistry
    from harness.providers.anthropic import AnthropicConfig, AnthropicProvider
    from harness.sensitivity import Level

    usage = NS(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0)
    answer = NS(stop_reason="end_turn", content=[NS(type="text", text="hi from b")], usage=usage)

    class Client:
        def __init__(self, result):
            self.result = result

        def create(self, **kw):
            if isinstance(self.result, Exception):
                raise self.result
            return self.result

        def stream(self, **kw):
            return self.create(**kw)

    a = AnthropicProvider(Client(QuotaError("PerDay")), AnthropicConfig(stream=False), id="a",
                          clearance=Level.RESTRICTED)
    b = AnthropicProvider(Client(answer), AnthropicConfig(stream=False), id="b", clearance=Level.RESTRICTED)
    agent = Agent(Failover([a, b]), ToolRegistry())
    result = agent.run("hello")
    assert result.final_text == "hi from b"
    # the reply is filed under the model that wrote it, so provider-only data is replayed to it alone
    # (harness's providers_used is noted before the call, so it still names "a")
    assert agent.transcript[-1].raw_provider == "b"


def test_flaky_errors_skip_a_provider_for_one_request_only():
    a = Fake("a", Overloaded("model overloaded"), "a-later")
    b = Fake("b", "b-now")
    f = Failover([a, b])
    assert f.complete("s", [], []) == "b-now" and f.id == "b"
    assert "a" not in failover.SPENT  # not dropped for the night
    assert Failover([a, b]).complete("s", [], []) == "a-later"  # the next request tries a again


def test_malformed_tool_call_moves_on_and_all_failing_raises_the_last_error():
    assert classify(BadToolCall("Failed to parse tool call arguments as JSON")) == "flaky"
    assert classify(BadToolCall("messages: field required")) == "other"
    f = Failover([Fake("a", BadToolCall("tool call parse")), Fake("b", Overloaded("503"))], overload_waits=0)
    with pytest.raises(AllSpent, match="last error: Overloaded"):
        f.complete("s", [], [])


def test_the_model_that_answered_keeps_the_conversation():
    a = Fake("a", Overloaded("503"))
    b = Fake("b", "b-1", "b-2")
    f = Failover([a, b])
    assert [f.complete("s", [], []), f.complete("s", [], calls_by("b"))] == ["b-1", "b-2"]
    assert a.calls == 1  # it recovered, but the conversation is b's now


def test_when_every_model_left_is_overloaded_it_waits_and_tries_them_again():
    slept = []
    a = Fake("a", BadToolCall("tool call parse"))
    b = Fake("b", Overloaded("503"), Overloaded("503"), "b-at-last")
    f = Failover([a, b], sleep=slept.append, wait_s=1)
    assert f.complete("s", [], []) == "b-at-last" and slept == [1, 2]
    assert a.calls == 1  # a malformed call is not something to wait out


def test_a_400_on_another_models_tool_calls_goes_back_to_whoever_made_them():
    slept = []
    a = Fake("a", Overloaded("503"), "a-again")  # it has the conversation, and is overloaded for a moment
    b = Fake("b", BadRequest("Error code: 400"))  # it refuses a's tool calls
    f = Failover([a, b], sleep=slept.append, wait_s=1)
    assert f.complete("s", [], calls_by("a")) == "a-again" and slept == [1]
    with pytest.raises(BadRequest):  # on its own conversation a 400 is a real error
        Failover([Fake("b", BadRequest("Error code: 400")), Fake("a", "never")]).complete("s", [], calls_by("b"))


def test_gemini_gets_a_stand_in_signature_for_calls_it_did_not_make():
    def sent(transcript):
        p = sign_foreign_calls(OpenAICompatProvider(None, OpenAIConfig("gemini-x"), id="g2"))
        [msg] = [m for m in p.request("s", [], transcript)["messages"] if m.get("tool_calls")]
        return [c.get("extra_content") for c in msg["tool_calls"]]

    real = {"extra_content": {"google": {"thought_signature": "real"}}}
    stand_in = {"google": {"thought_signature": "skip_thought_signature_validator"}}
    assert sent(calls_by("g1", real)) == [stand_in, None]  # another Gemini's signature is not replayed
    assert sent(calls_by("groq")) == [stand_in, None]
    assert sent(calls_by("g2", real)) == [real["extra_content"], None]  # its own is, verbatim
