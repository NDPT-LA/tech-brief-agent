import type { CrewId } from "./crew";
import type { Action } from "./types";

export const BEATS = {
  enter: { label: "Vào vị trí", duration: 2.05 },
  approach: { label: "Tiếp cận nguồn", duration: 1.95 },
  seed: { label: "Lưu dấu nguồn", duration: 2.1 },
  case: { label: "Rà nguồn", duration: 2.25 },
  bust: { label: "Tín hiệu bị chặn", duration: 1.85 },
  peek: { label: "Đọc hồ sơ", duration: 2.1 },
  grab: { label: "Thu thập tin", duration: 2.15 },
  exit: { label: "Rút về điểm hẹn", duration: 1.95 },
  verify: { label: "Kiểm định nguồn", duration: 2.35 },
  drop: { label: "Loại tin", duration: 1.85 },
  clear: { label: "Duyệt tin", duration: 2.25 },
  search: { label: "Tìm kiếm bổ sung", duration: 2.35 },
  message: { label: "Nhắn tin", duration: 2.15 },
  draft: { label: "Soạn bản nháp", duration: 2.45 },
  flag: { label: "Báo lỗi bản nháp", duration: 2.3 },
  approve: { label: "Phê duyệt bản nháp", duration: 2.35 },
  publish: { label: "Phát bản tin", duration: 3.2 },
} satisfies Record<Action, { label: string; duration: number }>;

export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

export const SIGNATURE_SKILLS = {
  kitsu: { label: "Mở khóa tín hiệu", action: "case" },
  doc: { label: "Mở hồ sơ nghiên cứu", action: "peek" },
  patch: { label: "Ghép mô-đun", action: "case" },
  ghost: { label: "Dò mạng", action: "search" },
  lens: { label: "Lấy nét quang học", action: "case" },
  riot: { label: "Sàng tin đường phố", action: "case" },
  wire: { label: "Bắt tín hiệu", action: "case" },
  moth: { label: "Quét kiểm định", action: "verify" },
  vega: { label: "Phát bản tin", action: "publish" },
  noir: { label: "Đóng dấu phê duyệt", action: "approve" },
} satisfies Record<CrewId, { label: string; action: Action }>;
