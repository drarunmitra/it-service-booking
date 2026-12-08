import { t, type Locale } from "@/i18n";
import type { Status } from "@/domain/booking";

/** Text + colour, never colour alone. */
export const StatusChip = ({ status, locale }: { status: Status; locale: Locale }) =>
  <span className={`chip ${status}`}>{t(locale, `status.${status}`)}</span>;
