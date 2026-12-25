/**
 * Desktop pop-ups: your browser shows a new notification outside the page, while an app tab is open. Its permission
 * and your on/off belong to this browser, so they live here and not in the database. Only the screens call this.
 */
const ON = "jh-popups";
const SEEN = "jh-popups-seen";

/** "blocked": you (or the browser) said no, and only the browser's site settings can undo that. */
export type PopupState = "loading" | "unsupported" | "blocked" | "off" | "on";

// Browser storage can be missing or refuse: the pop-ups then simply stay off.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing to do: see above.
  }
}

const changed = () => window.dispatchEvent(new Event("popups-changed"));

export function popupState(): PopupState {
  if (!("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && read(ON) === "on" ? "on" : "off";
}

/** Calls back when the state changes here or in another tab. */
export function subscribePopups(callback: () => void) {
  window.addEventListener("popups-changed", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("popups-changed", callback);
    window.removeEventListener("storage", callback);
  };
}

/** Shows one pop-up. A pop-up with the same tag replaces the last, so two open tabs don't show it twice. */
export function showPopup(popup: { title: string; body?: string | null; tag: string; onClick?: () => void }) {
  try {
    const shown = new Notification(popup.title, { body: popup.body ?? undefined, tag: popup.tag, icon: "/favicon.ico" });
    shown.onclick = () => {
      window.focus();
      shown.close();
      popup.onClick?.();
    };
  } catch {
    // The browser refused: the Notifications page still has it.
  }
}

export const testPopup = () => showPopup({ title: "Job Hunt", body: "Desktop pop-ups work. New notifications will show like this.", tag: "jh-test" });

/** Asks the browser's permission (once: it remembers your answer), then turns them on and shows that they work. */
export async function turnPopupsOn() {
  if ((await Notification.requestPermission()) === "granted") {
    write(ON, "on");
    testPopup();
  }
  changed();
}

export function turnPopupsOff() {
  write(ON, "off");
  changed();
}

/** The newest notification this browser has dealt with; null the first time. */
export function seenThrough(): number | null {
  const id = Number(read(SEEN) ?? NaN);
  return Number.isInteger(id) ? id : null;
}

export const setSeenThrough = (id: number) => write(SEEN, String(id));
