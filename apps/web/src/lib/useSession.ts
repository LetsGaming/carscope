import { ref, type Ref } from "vue";
import { api, ApiError, onUnauthorized } from "./api";

const owner = ref(false);
const loginAvailable = ref(false);
/** True after a session ended on its own, until the next login. */
const expired = ref(false);
const loginError = ref<string | null>(null);
const wrongPassword = ref(false);
const logoutError = ref<string | null>(null);

function lose(): void {
  if (owner.value) expired.value = true;
  owner.value = false;
}

onUnauthorized(lose);

const LOGIN_ERRORS: Readonly<Record<number, string>> = {
  401: "Falsches Passwort.",
  429: "Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.",
};

async function load(): Promise<void> {
  try {
    const session = await api.session();
    loginAvailable.value = session.loginAvailable;
    if (session.owner) owner.value = true;
    else lose();
  } catch {
    // Unreachable is not logged out: the last known state stays.
  }
}

async function login(password: string): Promise<boolean> {
  loginError.value = null;
  wrongPassword.value = false;
  try {
    await api.login(password);
  } catch (e) {
    wrongPassword.value = e instanceof ApiError && e.status === 401;
    loginError.value = (e instanceof ApiError ? LOGIN_ERRORS[e.status] : undefined)
      ?? "Anmeldung nicht möglich.";
    return false;
  }
  expired.value = false;
  owner.value = true;
  return true;
}

async function logout(): Promise<void> {
  logoutError.value = null;
  try {
    await api.logout();
  } catch {
    logoutError.value = "Abmelden nicht möglich. Die Anmeldung besteht noch.";
    return;
  }
  expired.value = false;
  owner.value = false;
}

/** One state for the whole app: there is one browser session. */
export function useSession(): {
  owner: Ref<boolean>;
  loginAvailable: Ref<boolean>;
  expired: Ref<boolean>;
  loginError: Ref<string | null>;
  wrongPassword: Ref<boolean>;
  logoutError: Ref<string | null>;
  load: () => Promise<void>;
  login: (password: string) => Promise<boolean>;
  logout: () => Promise<void>;
} {
  return { owner, loginAvailable, expired, loginError, wrongPassword, logoutError, load, login, logout };
}
