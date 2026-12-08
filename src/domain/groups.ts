import type { Status } from "./booking";

export type Group = "action" | "field" | "collect" | "done";
export const GROUP_ORDER: Group[] = ["action", "field", "collect", "done"];

export const groupOf = (s: Status): Group =>
  s === "requested" || s === "confirmed" ? "action"
  : s === "assigned" || s === "en_route" || s === "in_progress" ? "field"
  : s === "completed" ? "collect"
  : "done";
