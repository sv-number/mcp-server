// Thin client over the SV Number handler API.
//
// The API answers with plain text markers and HTTP 200, so every reply is checked against
// the marker it is supposed to start with before anything is parsed out of it.

const BASE = process.env.SVN_API_BASE
  ?? "https://sms-verification-number.com/stubs/handler_api";
const LANG = process.env.SVN_LANG ?? "en";

// The API key rides in the query string of every request, so the base URL is a
// security boundary: anything but https to the expected host would ship the key
// in cleartext or straight to an attacker host. The key is never echoed here.
const BASE_URL = new URL(BASE);
if (BASE_URL.protocol !== "https:"
    || !(BASE_URL.hostname === "sms-verification-number.com"
         || BASE_URL.hostname.endsWith(".sms-verification-number.com"))) {
  throw new Error("SVN_API_BASE must be an https URL on sms-verification-number.com "
    + "(subdomains allowed). Refusing to start: the API key travels in every request URL.");
}

export class ApiError extends Error {
  constructor(public marker: string, message: string) {
    super(message);
  }
}

// what the markers mean, in words an agent can act on
const ERRORS: Record<string, string> = {
  BAD_KEY: "The API key is not accepted. Check SVN_API_KEY.",
  // checked against the live API: an unknown service, an unknown country and an unknown
  // activation id all come back as ERROR_API, so this is not only a server-side failure
  ERROR_API: "Either the parameters are wrong (unknown service, country or activation id) "
    + "or the provider had a hiccup. Check the values against list_services and "
    + "list_countries before retrying.",
  ERROR_SQL: "Server-side error on the provider side. Retry with a backoff.",
  BAD_ACTION: "Malformed parameters, for example an activation id that is not a number.",
  NO_METHOD: "Unknown action.",
  BAD_STATUS: "The activation is not in a state where that call makes sense: it may be "
    + "cancelled, already finished, or still waiting for its first code.",
  NO_BALANCE: "The account balance is empty. It has to be topped up before ordering.",
  NO_NUMBERS: "No numbers for this country and service right now. Change country, or set operator to any.",
  NO_ACTIVATION: "Unknown activation id, or the 20 minutes already ran out.",
  CANNOT_BEFORE_2_MIN: "This cancel came too early for the API. Wait a couple of minutes and repeat.",
  REQUEST_LIMIT: "Over the rate limit. Slow the polling down.",
  WRONG_MAX_PRICE: "The max price is below the current minimum for this service.",
  BANNED: "The account is blocked.",
};

function explain(reply: string): string {
  const head = reply.split(":")[0];
  // the reply is provider-controlled text landing in an agent's context: cap it
  // so a hostile or broken upstream cannot flood or instruct the model
  return ERRORS[head] ?? `The API answered: ${reply.slice(0, 300)}`;
}

// `key` lets a caller pass the key explicitly (the AI SDK entry point); without it the
// environment is used, as before. The key goes into the request URL only, never into a
// return value or an error message.
export async function call(action: string, params: Record<string, string | number> = {},
                           key = process.env.SVN_API_KEY): Promise<string> {
  if (!key) throw new Error("SVN_API_KEY is not set in the environment.");

  const query = new URLSearchParams({ api_key: key, action, lang: LANG });
  for (const [name, value] of Object.entries(params)) query.set(name, String(value));

  let response: Response;
  try {
    // redirect "error": a 30x to http or a foreign host would carry the key out
    response = await fetch(`${BASE_URL}?${query}`, { headers: { Accept: "*/*" },
                                                     redirect: "error" });
  } catch {
    // never rethrow the raw error: runtimes are free to quote the request URL
    // (with the api_key in the query) in fetch failure messages
    throw new Error("Network error reaching the SV Number API.");
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} from the API.`);
  return (await response.text()).trim();
}

/** Calls an action that must answer with `marker`, and returns the reply. */
export async function expect(marker: string, action: string,
                             params: Record<string, string | number> = {},
                             key?: string): Promise<string> {
  const reply = await call(action, params, key);
  if (!reply.startsWith(marker)) throw new ApiError(reply.split(":")[0], explain(reply));
  return reply;
}

export async function json<T>(action: string, params: Record<string, string | number> = {},
                              key?: string): Promise<T> {
  const reply = await call(action, params, key);
  try {
    return JSON.parse(reply) as T;
  } catch {
    throw new ApiError(reply.split(":")[0], explain(reply));
  }
}

// "4s", "" or "0" would collapse wait_for_code into a setTimeout(0) hammer loop
// against the API (REQUEST_LIMIT, then BANNED); clamp to a sane integer range.
const POLL = Number(process.env.SVN_POLL_SECONDS ?? 4);
export const pollSeconds = Number.isFinite(POLL) && POLL >= 2 && POLL <= 60
  ? Math.floor(POLL) : 4;
