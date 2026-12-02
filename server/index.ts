import { launchAccess } from "./launchAccess";
import { backupsRoute, startBackups } from "./backup";
import { countryForTimezone, defaultHours, typeOfNumber, type Business, type IndustryKey, type NumberState, type Settings, type Voice } from "../src/lib/shared";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import {
  AuthError,
  acceptInvite,
  account,
  appUrl,
  changeRole,
  clearCookie,
  createOrg,
  invite,
  inviteInfo,
  removeMember,
  renameOrg,
  memberResetLink,
  requestReset,
  requireRole,
  resetPassword,
  revokeInvite,
  sessionCookie,
  sessionFrom,
  signIn,
  signOut,
  signUp,
  signupOpen,
  bootstrapOwner,
  firstLogin,
  singleAgency,
  switchOrg,
  team,
  updateProfile,
  type Ctx,
} from "./accounts";
import { isLocal } from "./auth";
import { migrate, sql } from "./db";
import { checkEmail, connectEmail, connectedClientIds, disconnectEmail, emailStatus, setEmailMode } from "./email";
import { SAMPLE_OWNED, attachNumber, detachNumber, ownedUnassigned, sampleOwned } from "./ownNumbers";
import { checkBuyable, sampleNumbers, searchFor } from "./numbers";
import { ValidationError, buildInstructions, greetingOf, knowledgeFor, normaliseSettings } from "./prompt";
import { clientsWithBooking, getClient, getOrgClient, insertClient, listClients, orgOfClient, removeClient, saveClient } from "./store";
import { TelnyxError, enterOrg, hasKey, runAsOrg, telnyx } from "./telnyx";
import { createTestLogins, ensureSandbox, fakeProvider, isDemo, resetSandbox, sandboxOrgId } from "./sandbox";
import { callDetail, listCalls } from "./calls";
import { startCallSync } from "./callsync";
import { industryKeyOf, workspaceBusinesses } from "./answered";
import { audit } from "./audit";
import { deleteAgency, deleteOwnAccount, previewAgencyDelete } from "./deletion";
import { supportSeller } from "./supportAccess";
import { readOnlyView, supportGate } from "./supportChanges";
import { startSupportSync, supportPublicRoutes, supportSettingsRoute } from "./supportSync";
import { startTicketSync, ticketRoutes } from "./tickets";
import { startAutoUpdate, updatesRoute } from "./autoUpdate";
import { installLogCapture } from "./problems";
import { OTHER_BRAND, UI_PRODUCT, brandedIndex } from "./product";
import { agencySnapshot, consoleRoutes, isClientPaused } from "./routes/console";
import { assistantRoute, createLimiter } from "./assistant";
import { helperRoute } from "./helper";
import { helperDeps, telnyxSpeaker } from "./helperLive";
import { webchatAdmin, webchatPublic } from "./webchat";
import { liveTelegramDeps, telegramAdmin, telegramHook, type TelegramDeps } from "./telegram";
import { manageRoutes, setManageDeps } from "./routes/manage";
import { signupRoutes } from "./routes/signup";
import { automationHooks, automationRoutes } from "./routes/automations";
import { applyAutomations, bookingBlocked, startAutomations, withAutomations } from "./automations";
import { workspaceRoutes } from "./routes/workspace";
import { workspaceMoreRoutes } from "./routes/workspaceMore";
import { pipedreamConsoleRoutes } from "./routes/apps";
import type { ClientAccess, RouteArgs } from "./routes/http";
import { withinSeconds } from "./timeout";
import { sourceDownloadRoute } from "./sourceDownload";
import { domainLinkRoute } from "./domainLink";
import { changeBrand, installLook, ownBrand, serveAsset, uploadAsset } from "./brand";
import { accessibleClients, customerClientId, setFollowUpStage, customersFor, inviteCustomer, removeCustomer, revokeCustomerInvite } from "./customers";
import { createRequest, declineRequest, listRequests, markDone, pendingCount, pendingRequest, requestsForClient, settleRequests } from "./numberRequests";
import { createAgency, exitView, inviteAgencyOwner, viewAs, isSuspended, listAgencies, telnyxSettings, updateAgency } from "./agencies";
import { canBuyNumbers, canUseOwnNumbers, canUseTwilio, connectPhoneAccount, connectTwilio, disconnectPhoneAccount, disconnectTwilio, phoneAccount, pretendAccount, requirePhoneAccount, testPhoneKeys, testTwilio, twilioAccount } from "./phoneAccount";
import { availableTwilioNumbers, isTestTwilio, requireTwilio, twilioNumbersFor, twilioRegulatory } from "./twilio";
import { previewEmail, sendOwnSimText, sendSimText, startOwnTextSim, startTextSim } from "./simulator";
import {
  connectFromLink,
  connectInfo,
  createConnectLink,
  disconnectFromLink,
  revokeConnectLink,
  dashboardSignInStart,
  signInFinish,
  signInStart,
} from "./connect";
import {
  availability,
  book,
  bookingLive,
  callback,
  loadPublicUrl,
  probePublicUrl,
  watchPublicUrl,
  newToken,
  publicUrl,
  requestsFor,
  savePublicUrl,
  tokenMatches,
} from "./booking";
import { CalendarError, calendarLink, disconnectCalendar, providerOf, upcomingEvents } from "./calendars";
import { mailerReady, startOutbox } from "./mailer";
import { checkEmailAddress, checkWebhookUrl, webhookSecret } from "./notify";
import { calendarSignInAvailable } from "./oauth";
import { serveFeed } from "./calendarFeed";
import { refresh as loadPlatformSettings } from "./platformSettings";
import { platformSettingsRoutes } from "./platformSettingsApi";
import { emailSettingsRoutes } from "./emailSettings";
import type { BookingProvider, BookingState } from "../src/lib/shared";
import { connectNumberForTexts, enableTexting, sendTestText, textingState } from "./texting";
import { chooseTextNumber, releaseTextNumber, repointTwilioTexts, setTexts, splitNumbers, textsAfterBuy, textsStatus } from "./textsControl";
import { agencyNumbers, textChoicesFrom, type NumberAccess } from "./numberList";
import { recordNumbers, startNumberSync } from "./numberSync";
import { BOOKING_TOOL_DEFS } from "./booking";
import { VapiError, asProvider, connectedEngines, installProvider, ownKeyInstall, providerOfClient, providerOfOrg } from "./voice/config";
import { providerById, voiceFor, voiceForOrg } from "./voice";
import { telnyxVoicePreview } from "./voice/telnyx";
import { ENGINE_LABEL, NUMBER_RULE, closestVoice, numberFits, pickEngine, sourceOfAttach } from "./voice/engines";
import type { VoiceProvider } from "./voice/provider";
import { toolAllowed } from "./voice/tools";
import { startVapiHours } from "./voice/vapiHours";
import { vapiCallerHook, vapiEvents, vapiToolHook } from "./voice/vapiWebhook";
import { telnyxTextHook, twilioTextHook } from "./smsBot";
import { checkOpenRouterKey, clearLlmKey, LlmError, llmKeyState, parseOpenRouterKey, saveLlmKey } from "./llm";
import { providerStatus, startProviderAlerts } from "./providerStatus";
import { cancel as cancelBooking, cancelFromDashboard, findBooking, reschedule as rescheduleBooking } from "./bookingChange";

// The last 200 log lines (scrubbed) and a problem list for the support heartbeat (server/problems.ts).
installLogCapture();

const PORT = Number(process.env.API_PORT ?? 8791);
// The voices on offer: the agency's voice engine's list (Telnyx's Australian voices, or Vapi's),
// or a named engine's (the wizard's Voice engine choice, when the agency has both).
async function loadVoices(engine?: string | null): Promise<Voice[]> {
  if (engine === "telnyx" || engine === "vapi") return providerById(engine).voices();
  return (await voiceForOrg()).voices();
}

/** The engines an agency can pick from in the new-receptionist wizard (both, when it has both connected). */
async function voiceEngines(orgId: string) {
  const connected = await connectedEngines(orgId);
  const fallback = await providerOfOrg(orgId);
  return {
    engines: (["telnyx", "vapi"] as const).map((id) => ({ id, label: ENGINE_LABEL[id], connected: connected.includes(id), recommended: id === "telnyx" })),
    // Telnyx is recommended when both are there; otherwise the one the agency has.
    default: connected.length > 1 ? "telnyx" : pickEngine(null, connected, fallback),
  };
}

async function voiceNames(provider: VoiceProvider): Promise<Map<string, string>> {
  return new Map((await provider.voices()).map((v) => [v.id, v.name]));
}

// The script, with the business's published knowledge items (server/routes/manage.ts).
async function instructionsFor(client: Business, settings = client.settings): Promise<string> {
  return buildInstructions(settings, bookingLive(client) ? { minutes: client.booking!.minutes } : null, await knowledgeFor(client.id));
}

// Pushes the script and tools that match the client's booking setup to the voice engine.
// A demo receptionist has no assistant: its script is only saved.
async function syncAssistant(client: Business): Promise<Business> {
  if (isDemo(client.assistantId)) {
    const next = { ...client, instructions: await instructionsFor(client), updatedAt: new Date().toISOString() };
    await saveClient(next);
    return next;
  }
  const instructions = await instructionsFor(client);
  // Paused by the business: only the take-a-message tool stays (server/prompt.ts).
  const allowed = BOOKING_TOOL_DEFS.map((d) => d.name).filter((n) => toolAllowed(client.settings, n));
  await voiceFor(client).syncAssistant(client, instructions, allowed);
  const next = { ...client, instructions, updatedAt: new Date().toISOString() };
  await saveClient(next);
  return next;
}

async function syncAll(): Promise<void> {
  for (const c of await clientsWithBooking()) {
    const orgId = await orgOfClient(c.id);
    await runAsOrg(orgId, () => syncAssistant(c)).catch((err) => console.error(`[booking ${c.id}] sync failed:`, err.message));
  }
  await repointTwilioTexts();
}

async function bookingState(client: Business): Promise<BookingState> {
  const setup = client.booking;
  const provider = setup ? providerOf(client) : null;
  const { token, ...visible } = setup ?? ({} as any);
  return {
    setup: setup ? { ...visible, provider } : null,
    calendar: provider && provider !== "builtin" ? await calendarLink(client.id) : null,
    signIn: await calendarSignInAvailable(),
    emailReady: mailerReady(),
    webhookSecret: setup?.leadWebhook ? webhookSecret(token) : "",
    publicUrl: publicUrl(),
    live: bookingLive(client),
    requests: await requestsFor(client.id),
    upcoming: provider === "builtin" ? await upcomingEvents(client.id) : [],
  };
}

const MINUTES = [15, 20, 30, 45, 60, 90];
const PROVIDERS: BookingProvider[] = ["builtin", "google", "microsoft"];

const nearestMinutes = (n: number) => MINUTES.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));

// An explicit length wins; otherwise the profile's default appointment length (snapped to
// the lengths the calendar offers), otherwise 30. Open times are the business's opening hours.
function bookingDefaults(settings: Settings, minutes?: unknown) {
  const fromProfile = settings.profile?.appointmentMinutes;
  return {
    provider: "builtin" as BookingProvider,
    token: newToken(),
    minutes: MINUTES.includes(Number(minutes)) ? Number(minutes) : fromProfile ? nearestMinutes(fromProfile) : 30,
    enabled: true,
    notifyEmail: "",
    leadWebhook: "",
    createdAt: new Date().toISOString(),
  };
}

async function setUpBooking(client: Business, input: any) {
  const provider: BookingProvider = PROVIDERS.includes(input?.provider) ? input.provider : "builtin";
  if (client.booking) {
    // The built-in calendar is already there (it is on from the start): switch it on and take what was asked for.
    if (provider === "builtin" && providerOf(client) === "builtin") return changeBooking(client, { ...input, enabled: true });
    throw new ValidationError("This receptionist already has a calendar. Remove it first to switch.");
  }
  if (provider !== "builtin" && !(await calendarSignInAvailable())[provider]) {
    throw new ValidationError(`${provider === "google" ? "Google" : "Outlook"} Calendar isn't switched on yet. Ask your account owner to switch this on.`);
  }
  const next: Business = {
    ...client,
    booking: {
      ...bookingDefaults(client.settings, input?.minutes),
      provider,
      notifyEmail: checkEmailAddress(input?.notifyEmail),
      leadWebhook: await checkWebhookUrl(input?.leadWebhook),
    },
  };
  await saveClient(next);
  return syncAssistant(next);
}

// The MCP header value is a secret: it never leaves the server once saved.
function noMcpSecret<T extends Business>(c: T): T {
  return c.mcp ? { ...c, mcp: { url: c.mcp.url, ...(c.mcp.headerName ? { headerName: c.mcp.headerName } : {}) } } : c;
}

async function changeBooking(client: Business, input: any) {
  if (!client.booking) throw new ValidationError("Set up a calendar first.");
  const booking = { ...client.booking, provider: providerOf(client) };
  if (typeof input?.enabled === "boolean") booking.enabled = input.enabled;
  if (input?.minutes !== undefined) {
    if (!MINUTES.includes(Number(input.minutes))) throw new ValidationError("Choose an appointment length from the list.");
    booking.minutes = Number(input.minutes);
  }
  if (typeof input?.requireApproval === "boolean") booking.requireApproval = input.requireApproval || undefined;
  if (input?.notifyEmail !== undefined) booking.notifyEmail = checkEmailAddress(input.notifyEmail);
  if (input?.leadWebhook !== undefined) booking.leadWebhook = await checkWebhookUrl(input.leadWebhook);
  return syncAssistant({ ...client, booking });
}

// Appointments already made stay where they are (the built-in ones are kept in
// case the calendar is set up again).
async function removeBooking(client: Business) {
  await disconnectCalendar(client.id);
  const { booking: _b, ...rest } = client;
  return syncAssistant(rest as Business);
}

// The first open day from tomorrow, in the business's time zone.
function nextOpenDate(client: Business): string {
  for (let i = 1; i <= 8; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: client.settings.timezone }).format(d);
    const day = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${date}T12:00:00Z`).getUTCDay()] as keyof Settings["hours"];
    if (client.settings.hours[day].open) return date;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: client.settings.timezone }).format(new Date(Date.now() + 86400000));
}

// The receptionist's tools call these from Telnyx's cloud, through the tunnel.
// They are the only routes reachable without the dashboard password, and each
// needs the client's own key.
async function hook(req: Request, clientId: string, action: string): Promise<Response> {
  const client = await getClient(clientId);
  if (!client || !tokenMatches(client.booking, req.headers.get("x-twin-key"))) return json({ error: "Not found" }, 404);
  const orgId = await orgOfClient(clientId);
  if (orgId && (await isSuspended(orgId))) return json({ error: "This service is paused. Take a message instead." });
  // One business paused from the console (clients.paused_at).
  if (await isClientPaused(clientId)) return json({ error: "This service is paused. Take a message instead." });
  enterOrg(orgId);
  if (client.settings.paused && action !== "callback") return json({ error: "The receptionist is paused, so nothing can be booked. Take a message with request_callback instead." });
  if (!client.booking!.enabled) return json({ error: "Booking is switched off. Offer to take a message instead." });
  const mode = client.settings.profile?.bookingMode;
  const changing = action === "find" || action === "reschedule" || action === "cancel";
  if ((action === "book" || changing) && (mode === "request" || mode === "message_only")) return json({ error: "Bookings aren't made directly. Use request_callback so the team can confirm." });
  if (action === "availability" && mode === "message_only") return json({ error: "Bookings aren't offered. Take a message with request_callback instead." });
  const closed = action === "callback" ? null : await bookingBlocked(client);
  if (closed) return json({ error: closed });
  const text = await req.text();
  if (text.length > 8000) return json({ error: "Too large." }, 413);
  let body: any = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }
  console.log(`[hook ${client.settings.businessName}] ${action} ${JSON.stringify(Object.keys(body))}`);
  try {
    if (action === "availability") return json(await availability(client, body));
    if (action === "book") return json(await book(client, body));
    if (action === "callback") return json(await callback(client, body));
    // The caller's own number, from the phone line (X-Twin-Caller), never from what the model says.
    const caller = req.headers.get("x-twin-caller") ?? "";
    if (action === "find") return json(await findBooking(client, body, caller));
    if (action === "reschedule") return json(await rescheduleBooking(client, body, caller));
    if (action === "cancel") return json(await cancelBooking(client, body, caller));
  } catch (err) {
    if (err instanceof CalendarError) {
      return json({ error: `${err.message} Use request_callback so the team can follow up.` });
    }
    throw err;
  }
  return json({ error: "Not found" }, 404);
}

// Also used by the self-serve business sign-up (server/routes/signup.ts). A "quick"
// create (sign-up, or "Create a business" in the Answered UI) fills what a short form
// doesn't ask: Answered's industry label becomes ours, the industry's usual hours,
// and the first recommended voice. With the fake provider key of the local tests,
// the receptionist is a demo one (no provider calls).
async function createClient(orgId: string, input: unknown, opts: { quick?: boolean } = {}): Promise<Business> {
  const asked = (input as { engine?: unknown } | null)?.engine;
  // The wizard's Voice engine pick (an agency with both connected); else the agency's engine.
  const provider = asked === "telnyx" || asked === "vapi" ? providerById(pickEngine(asked, await connectedEngines(orgId), await providerOfOrg(orgId))) : await voiceForOrg(orgId);
  // An agency that must bring its own phone account connects it first (Setup).
  await requirePhoneAccount(orgId, provider.id);
  const voices = await voiceNames(provider);
  const src = { ...((input ?? {}) as Record<string, unknown>) };
  if (opts.quick) {
    src.industry = industryKeyOf(src.industry);
    if (!src.hours) src.hours = defaultHours(src.industry as IndustryKey);
    if (!voices.has(String(src.voiceId ?? ""))) src.voiceId = [...voices.keys()][0];
  }
  const settings = normaliseSettings(src, voices);
  const instructions = buildInstructions(settings);
  if (fakeProvider()) {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const demo: Business = { id, assistantId: `demo-${id}`, settings, instructions, booking: bookingDefaults(settings), ...(provider.id === "vapi" ? { voiceProvider: "vapi" as const } : {}), createdAt: now, updatedAt: now };
    await insertClient(orgId, demo);
    return syncAssistant(demo);
  }
  const id = crypto.randomUUID();
  const assistantId = await provider.createAssistant(settings, instructions, id);

  const now = new Date().toISOString();
  const client: Business = {
    id,
    assistantId,
    settings,
    instructions,
    // Bookings work from the start, into the built-in calendar: nothing to set up.
    booking: bookingDefaults(settings),
    ...(provider.id === "vapi" ? { voiceProvider: "vapi" as const } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await insertClient(orgId, client);
  // The script and tools for booking. The receptionist exists either way; a failure here is put right by the next save or restart.
  return runAsOrg(orgId, () => syncAssistant(client)).catch((err) => {
    console.error(`[booking ${client.id}] couldn't add booking to the new receptionist:`, (err as Error).message);
    return client;
  });
}

async function updateClient(existing: Business, input: unknown): Promise<Business> {
  const settings = normaliseSettings(input, await voiceNames(voiceFor(existing)), existing.settings);
  const instructions = await instructionsFor(existing, settings);
  // (The demo receptionist has no assistant.)
  if (!isDemo(existing.assistantId)) await voiceFor(existing).updateAssistant(existing, settings, instructions);
  const client: Business = { ...existing, settings, instructions, updatedAt: new Date().toISOString() };
  await saveClient(client);
  return client;
}

/**
 * Moves a receptionist to the other voice engine: makes a new assistant there with everything
 * it has (profile, script and knowledge, booking tools, automations, the closest voice), switches
 * the receptionist over, then takes its numbers off the old assistant and deletes it. Numbers
 * don't move (a Telnyx number can't answer a Vapi receptionist, a Twilio one can't answer a
 * Telnyx one): they stay on their account, and the reply lists them so the screen can ask for
 * a compatible number. Nothing is changed if the new assistant can't be made.
 */
async function moveEngine(ctx: Ctx, orgId: string, client: Business, to: VoiceProvider["id"]): Promise<{ client: Business; detached: string[] }> {
  requireRole(ctx, "admin");
  const from = providerOfClient(client);
  if (from === to) throw new ValidationError(`${client.settings.businessName} already runs on ${ENGINE_LABEL[to]}.`);
  pickEngine(to, await connectedEngines(orgId), await providerOfOrg(orgId));
  await requirePhoneAccount(orgId, to);
  const target = providerById(to);
  const demo = isDemo(client.assistantId);

  const [oldVoices, newVoices] = await Promise.all([voiceFor(client).voices().catch(() => [] as Voice[]), target.voices()]);
  const current = oldVoices.find((v) => v.id === client.settings.voiceId) ?? { name: client.settings.voiceName };
  const voice = closestVoice(current, newVoices);
  const settings = voice ? { ...client.settings, voiceId: voice.id, voiceName: voice.name } : client.settings;
  const instructions = await instructionsFor(client, settings);

  const assistantId = demo ? client.assistantId : await target.createAssistant(settings, instructions, client.id);
  // The messaging profile goes with the old Telnyx assistant, unless it carries a picked Telnyx text number.
  const keepsProfile = client.textNumber?.via === "telnyx";
  const { voiceProvider: _old, numberSources: _src, textingProfileId: profileId, ...kept } = client;
  const rest = { ...kept, ...(profileId && (keepsProfile || from === "vapi") ? { textingProfileId: profileId } : {}) };
  const moved: Business = { ...rest, assistantId, settings, instructions, phoneNumbers: [], ...(to === "vapi" ? { voiceProvider: "vapi" as const } : {}), updatedAt: new Date().toISOString() };
  if (!demo) {
    try {
      // Booking tools and automations (recording, transfer, hours greeting, language, limits).
      const allowed = BOOKING_TOOL_DEFS.map((d) => d.name).filter((n) => toolAllowed(settings, n));
      await target.syncAssistant(moved, instructions, allowed);
      await target.applyAutomations(moved);
    } catch (err) {
      await target.deleteAssistant({ ...moved, textingProfileId: undefined }).catch(() => {});
      throw err;
    }
  }
  await saveClient(moved);

  // The old assistant: numbers off it first, then it goes. A failure here is logged, not
  // thrown: the receptionist already runs on the new engine.
  let detached = client.phoneNumbers ?? [];
  if (!demo) {
    const old = providerById(from);
    detached = await old.numbers.detachAll(client).catch((err) => {
      console.error(`[move ${client.id}] couldn't take numbers off the old assistant:`, (err as Error).message);
      return client.phoneNumbers ?? [];
    });
    await old.deleteAssistant(keepsProfile ? { ...client, textingProfileId: undefined } : client).catch((err) => console.error(`[move ${client.id}] couldn't delete the old assistant:`, (err as Error).message));
  }
  await audit(ctx, "receptionist.move_engine", { from, to, voice: settings.voiceName, numbers: detached.join(", ") }, { clientId: client.id });
  return { client: moved, detached };
}

/** The live and still-pending numbers of a receptionist, for the Texts switch. */
async function engineNumbers(ctx: Ctx, client: Business) {
  try {
    const { numbers, pending } = await numberState(ctx, client);
    return splitNumbers({ numbers, pending });
  } catch (err) {
    // The voice engine can't be asked (say, its assistant is gone): texts go by the numbers saved here.
    console.log(`[texting ${client.id}] using the saved numbers:`, (err as Error).message);
    const pending = client.pendingNumbers ?? [];
    return { active: (client.phoneNumbers ?? []).filter((n) => !pending.includes(n)), pending };
  }
}

async function numberState(ctx: Ctx, client: Business): Promise<NumberState> {
  // The demo receptionist never asks the carrier.
  if (isDemo(client.assistantId)) {
    const recorded = (client.phoneNumbers ?? []).map((n) => ({ id: n, phoneNumber: n, status: "active", type: typeOfNumber(n) }));
    const engine = voiceFor(client);
    return { provider: engine.id, support: { ...engine.numbers.support(), rule: NUMBER_RULE[engine.id] }, numbers: recorded, pending: [], balance: null, canBuy: await canBuyNumbers(ctx), canUseOwn: await canUseOwnNumbers(ctx), requests: await requestsForClient(client.id) };
  }
  const engine = voiceFor(client);
  const { numbers, pending, balance } = await engine.numbers.state(ctx, client);
  // Remember the connected numbers (and which are still waiting for approval) so the client list can show them
  // without asking again, and so a number approved later is noticed (server/numberSync.ts).
  await recordNumbers(client, { numbers, pending });
  return { provider: engine.id, support: { ...engine.numbers.support(), rule: NUMBER_RULE[engine.id] }, numbers, pending, balance, canBuy: await canBuyNumbers(ctx), canUseOwn: engine.id === "telnyx" && (await canUseOwnNumbers(ctx)), requests: await requestsForClient(client.id) };
}

// Numbers on the agency's own Telnyx account that none of its receptionists answers.
async function ownedNumbers(ctx: Ctx, orgId: string) {
  if (!(await canUseOwnNumbers(ctx))) throw new AuthError("Only an owner or admin of an agency on its own Telnyx account can use numbers it already owns.", 403);
  if (await pretendAccount(orgId)) return sampleOwned(await listClients(orgId));
  return ownedUnassigned(await listClients(orgId));
}

// Numbers on the agency's connected Twilio account, with the receptionist that answers each, and
// where Australian numbers stand with Twilio's regulatory bundle (the "waiting for approval" part).
async function twilioNumbers(ctx: Ctx, orgId: string) {
  if (!(await canUseTwilio(ctx))) throw new AuthError("Only an owner or admin of an agency with a Twilio account connected can use its numbers. Connect Twilio under Connections.", 403);
  const creds = await requireTwilio(orgId);
  const taken = new Map<string, string>();
  for (const c of await listClients(orgId)) {
    for (const n of c.phoneNumbers ?? []) taken.set(n, c.settings.receptionistName || c.settings.businessName || "another receptionist");
  }
  const [numbers, reg] = await Promise.all([twilioNumbersFor(creds, taken), twilioRegulatory(creds, "AU")]);
  return { numbers, regulatory: { approved: reg.approved, inReview: reg.inReview, consoleUrl: reg.consoleUrl }, test: isTestTwilio(creds) };
}

// Every number the agency has: receptionists' own, plus what its Telnyx and Twilio accounts hold (for who may see those).
async function allNumbers(ctx: Ctx, orgId: string) {
  const access: NumberAccess = { twilio: await canUseTwilio(ctx), telnyx: await canUseOwnNumbers(ctx), pretendTelnyx: await pretendAccount(orgId) };
  return agencyNumbers(orgId, await listClients(orgId), access);
}

// The numbers this receptionist can answer texts on.
async function textChoices(ctx: Ctx, orgId: string, client: Business) {
  requireRole(ctx, "admin");
  const { numbers, problems } = await allNumbers(ctx, orgId);
  return { choices: textChoicesFrom(client, numbers), problems };
}

// Connects or releases a number the agency already owns, then refreshes the receptionist's
// script and tools (the transfer and greeting lines mention its number).
async function changeOwnNumber(ctx: Ctx, orgId: string, client: Business, action: "attach" | "detach", input: any) {
  if (!(await canUseOwnNumbers(ctx))) throw new AuthError("Only an owner or admin of an agency on its own Telnyx account can use numbers it already owns.", 403);
  requireRole(ctx, "admin");
  if (providerOfClient(client) !== "telnyx") throw new ValidationError("This receptionist runs on Vapi. Bring a Twilio number under Call handling instead.");
  let movedFrom = "";
  if (isDemo(client.assistantId)) {
    // A demo receptionist (local test servers): the number is only recorded.
    const sample = SAMPLE_OWNED.find((n) => n.id === String(input?.numberId));
    const number = sample?.phoneNumber ?? client.phoneNumbers?.find((n) => n === String(input?.numberId));
    if (!number) throw new ValidationError("Choose one of your numbers from the list.");
    const numbers = action === "attach" ? [...new Set([...(client.phoneNumbers ?? []), number])] : (client.phoneNumbers ?? []).filter((n) => n !== number);
    await saveClient({ ...client, phoneNumbers: numbers, updatedAt: new Date().toISOString() });
    await audit(ctx, `number.${action}`, { number, demo: true }, { clientId: client.id });
  } else if (action === "attach") {
    const res = await attachNumber(await listClients(orgId), client, input);
    movedFrom = res.movedFrom;
    // An old Telnyx receptionist still listing this number (its assistant is gone) lets it go.
    for (const c of await listClients(orgId)) {
      if (c.id !== client.id && providerOfClient(c) === "telnyx" && c.phoneNumbers?.includes(res.number.phoneNumber)) {
        await saveClient({ ...c, phoneNumbers: c.phoneNumbers.filter((n) => n !== res.number.phoneNumber) });
      }
    }
    await audit(ctx, "number.attach", { number: res.number.phoneNumber, movedFrom }, { clientId: client.id });
  } else {
    const num = await detachNumber(client, input);
    await audit(ctx, "number.detach", { number: num.phoneNumber }, { clientId: client.id });
  }
  const state = await numberState(ctx, client);
  const fresh = (await getClient(client.id)) ?? client;
  const automationsError = await applyAutomations(fresh, { syncAssistant });
  return { ...state, movedFrom, ...(automationsError ? { automationsError } : {}) };
}

// The workspace's manage side (server/routes/manage.ts) uses the same receptionist plumbing.
setManageDeps({ updateClient, syncAssistant, setUpBooking, changeBooking, removeBooking, loadVoices, nextOpenDate });

// A redirect to a path on this server (Response.redirect needs an absolute URL).
const redirectTo = (path: string) => new Response(null, { status: 302, headers: { Location: path } });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// The built dashboard (bun run build). Served from here so one address carries
// both the pages and the API, which is what a public link points at.
const DIST = join(import.meta.dir, "..", "dist");

let ownIndex: { at: number; html: string } | null = null;

// Team demo: many agencies share one copy, so each sees its own name where the product's would be.
async function demoPage(path: string, req: Request): Promise<Response> {
  if (path.includes(".")) return page(path);
  const invited = path.match(/^\/invite\/([A-Za-z0-9_-]+)$/);
  let name = "";
  if (invited) name = (await inviteInfo(invited[1]).catch(() => null))?.orgName ?? "";
  else {
    const ctx = await sessionFrom(req).catch(() => null);
    if (ctx?.org && !ctx.user.platformAdmin) name = ctx.org.name;
  }
  if (!name) name = decodeURIComponent((req.headers.get("cookie") ?? "").match(/demo_brand=([^;]+)/)?.[1] ?? "");
  if (!name || !existsSync(join(DIST, "index.html"))) return page(path);
  return new Response(brandedIndex(readFileSync(join(DIST, "index.html"), "utf8"), name), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "same-origin", "Set-Cookie": `demo_brand=${encodeURIComponent(name)}; Path=/; SameSite=Lax; Max-Age=2592000` },
  });
}

function page(path: string): Response {
  if (!existsSync(join(DIST, "index.html"))) {
    return new Response("The dashboard hasn't been built yet. Run: bun run build", { status: 503 });
  }
  const wanted = normalize(join(DIST, path));
  // normalize() resolves any "../", so anything outside dist is refused here.
  const inside = wanted.startsWith(DIST + sep) && existsSync(wanted) && statSync(wanted).isFile();
  const hashed = inside && path.startsWith("/assets/");
  const index = join(DIST, "index.html");
  const file = inside ? wanted : index;
  // A copy sold under another name gets that name written into the page.
  if (file === index && OTHER_BRAND) {
    const at = statSync(index).mtimeMs;
    if (ownIndex?.at !== at) ownIndex = { at, html: brandedIndex(readFileSync(index, "utf8")) };
    return new Response(ownIndex.html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin" },
    });
  }
  return new Response(Bun.file(file), {
    headers: {
      "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    },
  });
}

const withCookie = (body: unknown, cookie: string, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Set-Cookie": cookie } });

const body = (req: Request) => req.json().catch(() => ({}));

// Who may use /api/workspace/<id> and /api/manage/<id>: see ClientAccess in server/routes/http.ts.
async function clientAccessFor(ctx: Ctx, orgId: string, id: string): Promise<{ client: Business; orgId: string; access: ClientAccess } | null> {
  if (ctx.viewing?.client) {
    if (ctx.viewing.client !== id) return null;
    const client = await getOrgClient(orgId, id);
    return client ? { client, orgId, access: "viewer" } : null;
  }
  if (ctx.role === "customer") {
    const [a] = await sql`
      select a.role from client_access a join clients c on c.id = a.client_id
      where a.user_id = ${ctx.user.id} and a.client_id = ${id} and c.org_id = ${orgId}`;
    const client = a ? await getOrgClient(orgId, id) : null;
    return client ? { client, orgId, access: a.role === "manager" ? "manager" : "viewer" } : null;
  }
  const own = await getOrgClient(orgId, id);
  if (own) return { client: own, orgId, access: "staff" };
  if (ctx.user.platformAdmin) {
    const any = await getClient(id);
    const owner = any ? await orgOfClient(id) : null;
    return any && owner ? { client: any, orgId: owner, access: "platform" } : null;
  }
  return null;
}

// Everyone signs in. A person only ever sees the receptionists of the
// organisation they're working in.
const telegramDeps = (): TelegramDeps => ({ ...liveTelegramDeps, publicUrl });

// The caller's address for rate limits: the last x-forwarded-for entry (the one our own proxy added), else the socket.
function callerAddress(req: Request, server?: { requestIP(r: Request): { address: string } | null }): string {
  const fwd = (req.headers.get("x-forwarded-for") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  return fwd[fwd.length - 1] || server?.requestIP(req)?.address || "unknown";
}

const previewLimiter = createLimiter(40, 10 * 60_000);

async function route(req: Request, server?: { requestIP(r: Request): { address: string } | null }): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  if (path.startsWith("/api/launch-access/") || url.searchParams.get("launch_portal") === "1") {
    const response = await launchAccess(req, url);
    if (response) return response;
  }
  const hookMatch = path.match(/^\/hooks\/([a-f0-9-]{36})\/(availability|book|callback|find|reschedule|cancel)$/);
  if (hookMatch && method === "POST") return hook(req, hookMatch[1], hookMatch[2]);
  // Vapi: its tool calls (the same hook behind an envelope) and its end-of-call reports.
  const vapiTool = path.match(/^\/hooks\/([a-f0-9-]{36})\/vapi\/(availability|book|callback|find|reschedule|cancel)$/);
  if (vapiTool && method === "POST") return vapiToolHook(req, vapiTool[1], vapiTool[2], hook);
  const vapiCaller = path.match(/^\/hooks\/vapi\/([a-f0-9-]{36})\/caller$/);
  if (vapiCaller && method === "POST") return vapiCallerHook(req, vapiCaller[1]);
  const vapiEvent = path.match(/^\/hooks\/vapi\/([a-f0-9-]{36})$/);
  if (vapiEvent && method === "POST") return vapiEvents(req, vapiEvent[1]);
  // Incoming texts (Telnyx's messaging webhook, Twilio's SmsUrl): answered by the text chatbot (server/smsBot.ts).
  const smsHook = path.match(/^\/hooks\/sms\/(telnyx|twilio)\/([a-f0-9-]{36})\/([A-Za-z0-9_-]{20,64})$/);
  if (smsHook && method === "POST") return smsHook[1] === "telnyx" ? telnyxTextHook(req, smsHook[2], smsHook[3]) : twilioTextHook(req, smsHook[2], smsHook[3]);
  // Telegram: a business's own bot posts its updates here (checked by the secret header, server/telegram.ts).
  const tgHook = path.match(/^\/hooks\/telegram\/([a-f0-9-]{36})$/);
  if (tgHook && method === "POST") return telegramHook(req, tgHook[1], telegramDeps());
  if (path.startsWith("/hooks/automations/")) return (await automationHooks(req, path)) ?? json({ error: "Not found" }, 404);
  // The website chat widget's public API (CORS-limited to the business's own websites).
  if (path.startsWith("/api/webchat/")) return (await webchatPublic(req, path, undefined, server)) ?? json({ error: "Not found" }, 404);

  // A business's bookings in its own calendar app (server/calendarFeed.ts): the long token in the address is the key.
  const feed = path.match(/^\/api\/calendar-feed\/([a-f0-9-]{36})\/([A-Za-z0-9_-]{32})\.ics$/);
  if (feed && (method === "GET" || method === "HEAD")) return serveFeed(feed[1], feed[2]);

  // Logos and backgrounds: public by random id.
  const brandAsset = path.match(/^\/brand\/([a-f0-9-]{36})$/);
  if (brandAsset && (method === "GET" || method === "HEAD")) return serveAsset(brandAsset[1]);

  if (!path.startsWith("/api/")) {
    if (method !== "GET" && method !== "HEAD") return json({ error: "Not found" }, 404);
    return process.env.DEMO_ROUTES === "1" ? await demoPage(path, req) : page(path);
  }

  // A browser sends its cookie with any request, so refuse changes that come
  // from a form on some other website.
  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin && new URL(origin).host !== host) return json({ error: "Not allowed." }, 403);
  }

  if (path === "/api/health") return json({ ok: true });

  // The setup provider's side of the heartbeat and Support access: a shared token, or a one-time link (server/supportSync.ts).
  if (path.startsWith("/api/support/") && path !== "/api/support/settings") return (await supportPublicRoutes(req, path, method)) ?? json({ error: "Not found" }, 404);

  // ---- Signing in and out (no session needed) ----
  if (path === "/api/session" && method === "GET") {
    const ctx = await sessionFrom(req);
    if (ctx) return json({ signedIn: true, ...(await account(ctx)) });
    const { open, firstRun } = await signupOpen();
    // `look` is the install's colours and light/dark default, for the sign-in page before anyone is signed in.
    const launchPortalAvailable = singleAgency() && (await sql`select 1 from launch_owner_links limit 1`).length > 0;
    return json({ signedIn: false, signupOpen: open, firstRun, singleAgency: singleAgency(), launchPortalAvailable, look: installLook() });
  }
  // Self-serve sign-up for agencies and businesses (the Answered build).
  if (path.startsWith("/api/signup/")) return (await signupRoutes(req, path, { createClient }, server)) ?? json({ error: "Not found" }, 404);
  if (path === "/api/signup" && method === "POST") return withCookie({ ok: true }, sessionCookie(req, await signUp(await body(req))), 201);
  // The one-time link from the setup wizard's done screen: signs the owner in once (server/accounts.ts firstLogin).
  if (path === "/api/welcome" && method === "POST") return withCookie({ ok: true }, sessionCookie(req, await firstLogin(await body(req), callerAddress(req, server))));
  if (path === "/api/login" && method === "POST") return withCookie({ ok: true }, sessionCookie(req, await signIn(await body(req))));
  if (path === "/api/logout" && method === "POST") {
    await signOut(await sessionFrom(req));
    return withCookie({ ok: true }, clearCookie(req));
  }
  if (path === "/api/password-reset" && method === "POST") {
    return json({ ok: true, ...(await requestReset(await body(req), appUrl(req))) });
  }
  const resetMatch = path.match(/^\/api\/password-reset\/([A-Za-z0-9_-]{20,100})$/);
  if (resetMatch && method === "POST") {
    return withCookie({ ok: true }, sessionCookie(req, await resetPassword(resetMatch[1], await body(req))));
  }
  const inviteMatch = path.match(/^\/api\/invites\/([A-Za-z0-9_-]{20,100})$/);
  if (inviteMatch) {
    if (method === "GET") return json(await inviteInfo(inviteMatch[1]));
    if (method === "POST") return withCookie({ ok: true }, sessionCookie(req, await acceptInvite(inviteMatch[1], await body(req))));
  }

  // The business's connect page. The token in the link is the only key, so these
  // work without an account and show nothing but the connection.
  const linkMatch = path.match(/^\/api\/connect\/([A-Za-z0-9_-]{20,64})(\/email)?$/);
  if (linkMatch) {
    const [, token, email] = linkMatch;
    if (!email && method === "GET") return json(await connectInfo(token));
    if (email && method === "PUT") return json(await connectFromLink(token, await req.json()));
    if (email && method === "DELETE") return json(await disconnectFromLink(token));
    return json({ error: "Not found" }, 404);
  }

  const oauthMatch = path.match(/^\/api\/oauth\/(google|microsoft)\/(start|callback)$/);
  if (oauthMatch && method === "GET") {
    const provider = oauthMatch[1] as "google" | "microsoft";
    if (oauthMatch[2] === "start") {
      const token = url.searchParams.get("t") ?? "";
      try {
        return Response.redirect(
          await signInStart(provider, token, url.searchParams.get("mode"), url.searchParams.get("purpose")),
          302,
        );
      } catch (err) {
        return redirectTo(`/connect/${encodeURIComponent(token)}?error=${encodeURIComponent((err as Error).message)}`);
      }
    }
    return redirectTo(await signInFinish(provider, url.searchParams));
  }

  // Set by `bun run tunnel` on a developer's computer whenever the public address changes.
  if (path === "/api/public-url" && method === "POST" && isLocal(req) && !process.env.PUBLIC_URL) {
    const { url: next } = (await req.json()) as { url?: string };
    if (typeof next !== "string" || !/^https:\/\/[a-z0-9.-]+$/i.test(next)) throw new ValidationError("Not a valid https address.");
    await savePublicUrl(next);
    await syncAll();
    return json({ url: next });
  }

  // ---- Everything below needs a signed-in person ----
  const ctx = await sessionFrom(req);
  if (!ctx) return json({ error: "Please sign in." }, 401);

  // A support sign-in (the setup provider's person, with the owner's permission) looks, and (unless the owner
  // switched "Support can make changes" off) can fix things, but never keys, billing, the owner or exports
  // (server/supportChanges.ts). Every change is written to the owner's audit log.
  const gate = supportGate(ctx, method, path, supportSeller());
  if (gate.action === "deny") return json({ error: gate.error }, 403);
  if (gate.action === "audit") await audit(ctx, "support.change", { summary: gate.summary });
  // Settings, "Support": the owner's switches for sharing stats and Support access.
  if (path === "/api/support/settings") return supportSettingsRoute(req, method, ctx);
  // The help menu's "Contact support": requests to the setup provider, or from a business to its agency (server/tickets.ts).
  if (path === "/api/tickets" || path.startsWith("/api/tickets/")) return (await ticketRoutes({ req, url, path, method, ctx, orgId: ctx.org?.id ?? "", appUrl: appUrl(req) })) ?? json({ error: "Not found" }, 404);
  // Settings, "Updates": the owner's automatic-updates switch (server/autoUpdate.ts).
  if (path === "/api/updates/settings" || path === "/api/updates/check") return updatesRoute(req, method, path, ctx);
  // Settings, "Your source code": a link to the full source of the version this agency runs (server/sourceDownload.ts).
  if (path === "/api/source-download") return sourceDownloadRoute(method, ctx);
  // Settings, "Web address": a short-lived way to the domain form on the owner's setup link (server/domainLink.ts).
  if (path === "/api/domain-link") return domainLinkRoute(method, ctx);
  // Settings, "Backups": the daily backup, the off-site copy and how long transcripts are kept (server/backup.ts).
  if (path === "/api/backups" || path.startsWith("/api/backups/")) return backupsRoute(req, method, path, ctx);

  // The Answered workspace: the businesses this person works with, in Answered's shapes.
  if (path === "/api/session/businesses" && method === "GET") return json(await workspaceBusinesses(ctx));

  // A person deleting their own account (Settings, Account): they're signed out as it goes.
  if (path === "/api/account" && method === "DELETE") {
    await deleteOwnAccount(ctx, await body(req));
    return withCookie({ ok: true }, clearCookie(req));
  }
  if (path === "/api/account" && method === "PUT") {
    await updateProfile(ctx, await body(req));
    return json(await account(ctx));
  }
  if (path === "/api/orgs" && method === "POST") {
    await createOrg(ctx, await body(req));
    return json(await account((await sessionFrom(req))!), 201);
  }
  if (path === "/api/orgs/switch" && method === "POST") {
    await switchOrg(ctx, (await body(req)).orgId);
    return json(await account((await sessionFrom(req))!));
  }

  // The platform team's view of every agency. Not scoped to a team.
  if (path.startsWith("/api/admin/")) {
    // Email sender and Google/Microsoft apps (Settings, "Email and calendars").
    // Settings, "Email": main and backup sender, test email, recent emails.
    if (path.startsWith("/api/admin/email-settings")) return (await emailSettingsRoutes(req, path, method, ctx)) ?? json({ error: "Not found" }, 404);
    if (path.startsWith("/api/admin/platform-settings")) return (await platformSettingsRoutes(req, path, method, ctx)) ?? json({ error: "Not found" }, 404);
    if (path === "/api/admin/number-requests" && method === "GET") {
      return json({ requests: await listRequests(ctx), pending: await pendingCount() });
    }
    const nr = path.match(/^\/api\/admin\/number-requests\/([a-f0-9-]{36})\/(fulfil|decline)$/);
    if (nr && method === "POST") {
      if (nr[2] === "decline") {
        await declineRequest(ctx, nr[1], await body(req));
      } else {
        const r = await pendingRequest(ctx, nr[1]);
        const input = (await body(req)) as { phoneNumber?: string; confirm?: boolean };
        const client = await getClient(r.client_id);
        if (!client) throw new ValidationError("That receptionist no longer exists.");
        // The number is bought in the receptionist's country (from its time zone).
        const country = countryForTimezone(client.settings.timezone);
        const picked = String(input.phoneNumber ?? "");
        if (checkBuyable(picked) !== country) {
          throw new ValidationError(`Pick ${country === "US" ? "a US" : "an Australian"} number: this receptionist is in ${country === "US" ? "the US" : "Australia"}.`);
        }
        // Australia: a mobile for a mobile request, a landline for a local one. In the
        // US there are no mobiles to buy, so any US number answers either.
        const wantMobile = r.kind === "mobile";
        if (country === "AU" && wantMobile !== picked.startsWith("+614")) {
          throw new ValidationError(`Pick a ${wantMobile ? "mobile" : "local"} number to match the request.`);
        }
        // The test lab's demo receptionist: nothing is bought, the number is only recorded.
        if (isDemo(client.assistantId)) {
          const fake = String(input.phoneNumber);
          await markDone(r.id, fake);
          await saveClient({ ...client, phoneNumbers: [fake], updatedAt: new Date().toISOString() });
          return json({ requests: await listRequests(ctx), pending: await pendingCount() });
        }
        // Bought on our account; each agency's receptionist still lives under its own team.
        const order = await voiceFor(client).numbers.buy(client, input);
        await markDone(r.id, order.phoneNumbers[0] ?? String(input.phoneNumber));
        await textsAfterBuy((await getClient(client.id)) ?? client, order).catch((err) => console.error(`[texting ${client.id}]`, err.message));
      }
      return json({ requests: await listRequests(ctx), pending: await pendingCount() });
    }
    if (path === "/api/admin/sandbox") {
      if (method === "GET") return json({ orgId: await sandboxOrgId() });
      if (method === "POST") return json({ orgId: await ensureSandbox(ctx) }, 201);
      if (method === "DELETE") {
        await resetSandbox(ctx);
        return json({ orgId: null });
      }
    }
    if (path === "/api/admin/sandbox/logins" && method === "POST") return json({ logins: await createTestLogins(ctx) }, 201);
    if (path === "/api/admin/view-as") {
      if (method === "POST") {
        const input = await body(req);
        await viewAs(ctx, input);
        await audit(ctx, "view_as.start", { orgId: input?.orgId ?? null, clientId: input?.clientId ?? null });
        return json(await account((await sessionFrom(req))!));
      }
      if (method === "DELETE") {
        await exitView(ctx);
        return json({ ok: true });
      }
    }
    if (path === "/api/admin/agencies") {
      if (method === "GET") return json({ agencies: await listAgencies(ctx) });
      if (method === "POST") return json(await createAgency(ctx, await body(req), appUrl(req)), 201);
    }
    // Team demo: make the agency with the logo and colour typed into the setup wizard.
    if (path === "/api/admin/demo-agency" && method === "POST" && process.env.DEMO_ROUTES === "1") {
      const input = await body(req);
      const made = await createAgency(ctx, input, appUrl(req));
      const [o] = await sql`select id from orgs where created_by = ${ctx.user.id} and name = ${String(input.name ?? "").trim()} order by created_at desc limit 1`;
      if (o) {
        const asOwner = { ...ctx, org: { ...ctx.org!, id: o.id }, role: "owner" as const };
        const scope = { orgId: o.id as string, clientId: null };
        const logo = String(input.logo ?? "").split(",")[1];
        if (logo) await uploadAsset(asOwner, scope, "logo", new Uint8Array(Buffer.from(logo, "base64"))).catch((e) => console.error("[demo logo]", e.message));
        if (input.colour) await changeBrand(asOwner, scope, { primaryColor: input.colour, accentColor: input.colour }).catch((e) => console.error("[demo colour]", e.message));
      }
      return json(made, 201);
    }
    const agencyDelete = path.match(/^\/api\/admin\/agencies\/([a-f0-9-]{36})(\/delete-preview)?$/);
    if (agencyDelete && agencyDelete[2] && method === "GET") return json(await previewAgencyDelete(ctx, agencyDelete[1]));
    if (agencyDelete && !agencyDelete[2] && method === "DELETE") {
      const done = await deleteAgency(ctx, agencyDelete[1], await body(req));
      return json({ ...done, agencies: await listAgencies(ctx) });
    }
    const agency = path.match(/^\/api\/admin\/agencies\/([a-f0-9-]{36})(\/invites)?$/);
    if (agency && agency[2] && method === "POST") return json(await inviteAgencyOwner(ctx, agency[1], await body(req), appUrl(req)), 201);
    if (agency && !agency[2] && method === "PUT") {
      await updateAgency(ctx, agency[1], await body(req));
      return json({ agencies: await listAgencies(ctx) });
    }
    return json({ error: "Not found" }, 404);
  }

  // Viewing as an agency or customer is look-only.
  if (readOnlyView(ctx) && method !== "GET" && method !== "HEAD") {
    return json({ error: `You're viewing ${ctx.viewing!.org} (read-only). Exit the view to make changes.` }, 403);
  }

  if (!ctx.org) return json({ error: "You're not in a team yet. Ask the platform team for an invite." }, 403);
  const orgId = ctx.org.id;
  if (!ctx.user.platformAdmin && (await isSuspended(orgId))) {
    return json({ error: "This account is paused. Contact the platform team." }, 403);
  }
  // Everything below that talks to Telnyx uses this team's own account.
  enterOrg(orgId);

  // The agency's Twilio account (Connections, optional): checked with Twilio before it's saved.
  if (path === "/api/twilio-account" || path === "/api/twilio-account/test") {
    if (ctx.role === "customer" && !ctx.user.platformAdmin) return json({ error: "Not allowed." }, 403);
    if (path.endsWith("/test")) {
      if (method !== "POST") return json({ error: "Not found" }, 404);
      return json(await testTwilio(ctx, await body(req)));
    }
    if (method === "GET") return json(await twilioAccount(ctx));
    if (method === "PUT") return json(await connectTwilio(ctx, await body(req)));
    if (method === "DELETE") return json(await disconnectTwilio(ctx));
    return json({ error: "Not found" }, 404);
  }

  // The agency's OpenRouter key (Connections): the text AI for the website chat, texts, email and summaries.
  if (path === "/api/openrouter-key") {
    if (ctx.role === "customer" && !ctx.user.platformAdmin) return json({ error: "Not allowed." }, 403);
    if (method === "GET") return json(await llmKeyState(orgId));
    if (method === "PUT") {
      requireRole(ctx, "admin");
      let key: string;
      try {
        key = parseOpenRouterKey(await body(req));
        await checkOpenRouterKey(key);
      } catch (err) {
        if (err instanceof LlmError) throw new ValidationError(err.message);
        throw err;
      }
      await saveLlmKey(orgId, key);
      await audit(ctx, "openrouter.connect", { last4: key.slice(-4) });
      return json(await llmKeyState(orgId));
    }
    if (method === "DELETE") {
      requireRole(ctx, "owner");
      await clearLlmKey(orgId);
      await audit(ctx, "openrouter.disconnect", {});
      return json(await llmKeyState(orgId));
    }
    return json({ error: "Not found" }, 404);
  }

  // Which services are running low (balances), for the owner (server/providerStatus.ts).
  if (path === "/api/provider-status" && method === "GET") {
    requireRole(ctx, "admin");
    const items = await providerStatus(orgId);
    return json({ items });
  }

  // The agency's own phone account (Setup and Connections): its Telnyx key, checked
  // against Telnyx before it's saved. Not for business users.
  if (path === "/api/phone-account" || path === "/api/phone-account/test") {
    if (ctx.role === "customer" && !ctx.user.platformAdmin) return json({ error: "Not allowed." }, 403);
    if (path.endsWith("/test")) {
      if (method !== "POST") return json({ error: "Not found" }, 404);
      return json(await testPhoneKeys(ctx, await body(req)));
    }
    if (method === "GET") return json(await phoneAccount(ctx));
    if (method === "PUT") return json(await connectPhoneAccount(ctx, await body(req)));
    if (method === "DELETE") return json(await disconnectPhoneAccount(ctx, url.searchParams.get("provider")));
    return json({ error: "Not found" }, 404);
  }

  // The agency help assistant (AI answers about the dashboard, streamed from OpenRouter).
  if (path === "/api/assistant") {
    return assistantRoute(req, ctx, {
      product: UI_PRODUCT,
      snapshot: async () => {
        const phone = (await account(ctx)).telnyx;
        return agencySnapshot(ctx, phone, singleAgency());
      },
    });
  }

  // The built-in Helper: the same assistant with tools (open a page, look things up, make or change a receptionist after a confirm card). server/helper.ts
  if (path.startsWith("/api/helper/")) {
    return helperRoute(req, path, ctx, helperDeps(ctx, {
      product: UI_PRODUCT,
      createClient,
      updateClient,
      snapshot: async () => agencySnapshot(ctx, (await account(ctx)).telnyx, singleAgency()),
      speak: telnyxSpeaker(orgId, () => providerById("telnyx").voices()),
    }));
  }

  // ---- The Answered UI's route modules (server/routes/*), wired once here ----
  if (path.startsWith("/api/automations/")) return (await automationRoutes({ req, url, path, method, ctx, orgId, appUrl: appUrl(req) }, { clientAccessFor, syncAssistant })) ?? json({ error: "Not found" }, 404);
  if (path.startsWith("/api/telegram/")) return (await telegramAdmin({ req, url, path, method, ctx, orgId, appUrl: appUrl(req) }, { clientAccessFor, telegram: telegramDeps() })) ?? json({ error: "Not found" }, 404);
  if (path.startsWith("/api/website-chat/")) return (await webchatAdmin({ req, url, path, method, ctx, orgId, appUrl: appUrl(req) }, { clientAccessFor, publicUrl })) ?? json({ error: "Not found" }, 404);
  const area = path.match(/^\/api\/(workspace|manage|console)(\/.*)?$/);
  if (area) {
    const base: RouteArgs = { req, url, path, method, ctx, orgId, appUrl: appUrl(req) };
    if (area[1] === "console") {
      // Agency staff and the platform team only.
      if (ctx.role === "customer" && !ctx.user.platformAdmin) return json({ error: "Not allowed." }, 403);
      return (await pipedreamConsoleRoutes(base)) ?? (await consoleRoutes(base, { createClient })) ?? json({ error: "Not found" }, 404);
    }
    let rest = area[2] ?? "";
    let client: Business | null = null;
    let clientOrgId: string | null = null;
    let access: ClientAccess | null = null;
    const one = rest.match(/^\/([a-f0-9-]{36})(\/.*)?$/);
    if (one) {
      const found = await clientAccessFor(ctx, orgId, one[1]);
      if (!found) return json({ error: "That business isn't shared with you." }, 404);
      ({ client, orgId: clientOrgId, access } = found);
      if (access === "viewer" && method !== "GET" && method !== "HEAD") {
        return json({ error: "Your access to this business is view-only. Ask a manager to change it." }, 403);
      }
      // Paused from the console: the business can look but not change anything.
      if (access === "manager" && method !== "GET" && method !== "HEAD" && (await isClientPaused(client!.id))) {
        return json({ error: "This business is paused. Contact your agency to resume it." }, 403);
      }
      if (clientOrgId !== orgId) enterOrg(clientOrgId);
      rest = one[2] ?? "";
    }
    const handler = area[1] === "workspace" ? async (a: Parameters<typeof workspaceRoutes>[0]) => (await workspaceRoutes(a)) ?? (await workspaceMoreRoutes(a)) : manageRoutes;
    return (await handler({ ...base, client, clientOrgId, access, rest })) ?? json({ error: "Not found" }, 404);
  }

  // End customers see their own receptionist's calls and nothing else.
  if (path.startsWith("/api/portal/")) {
    // The one thing a customer may change: where a follow-up stands.
    const stage = path.match(/^\/api\/portal\/([a-f0-9-]{36})\/follow-ups\/([A-Za-z0-9_-]{1,80})$/);
    if (stage && method === "PUT") {
      const mine = await customerClientId(ctx, stage[1]);
      await setFollowUpStage(mine, stage[2], ((await body(req)) as any)?.stage);
      return json({ ok: true });
    }
    if (method !== "GET") return json({ error: "Not found" }, 404);
    if (path === "/api/portal/clients") return json({ clients: await accessibleClients(ctx) });
    const portal = path.match(/^\/api\/portal\/([a-f0-9-]{36})\/(calls|bookings|receptionist|calls\/([A-Za-z0-9-]{8,80}))$/);
    if (!portal) return json({ error: "Not found" }, 404);
    const mine = await customerClientId(ctx, portal[1]);
    const client = await getOrgClient(orgId, mine);
    if (!client) return json({ error: "Not found" }, 404);
    if (portal[2] === "calls") {
      // Test calls and the text simulator are the agency's, not the customer's.
      const calls = (await listCalls(client, 100)).filter((c) => !c.simulated && c.channel !== "web");
      return json({ calls, receptionist: client.settings.receptionistName || "" });
    }
    if (portal[2] === "receptionist") {
      // What the business's receptionist knows. Read-only, and never the script, notes or keys.
      const s = client.settings;
      return json({
        businessName: s.businessName,
        receptionistName: s.receptionistName,
        industry: s.industry,
        suburb: s.suburb,
        timezone: s.timezone,
        hours: s.hours,
        services: s.services,
        greeting: s.greeting,
        tone: s.tone,
        voice: (s.voiceName ?? "").split(" - ")[0],
        phoneNumbers: client.phoneNumbers ?? [],
        agency: ctx.org!.name,
      });
    }
    if (portal[3]) return json(await callDetail(client, portal[3]));
    return json({ upcoming: await upcomingEvents(client.id), requests: await requestsFor(client.id) });
  }
  // A voice's Play button (Telnyx voices; the Vapi engine's clips are static files in /voice-previews). Anyone signed
  // in can play a sample, business users too (they pick their receptionist's voice), so this sits before the
  // business-user gate below. Failures are plain JSON errors: the page reads them and says what went wrong.
  if (path === "/api/voices/preview" && method === "GET") {
    // A sample costs a text-to-speech call on the agency's phone key: a per-person limit, and business users
    // never see the phone provider's own error text.
    const limit = previewLimiter.take(ctx.user.id);
    if (!limit.ok) return json({ error: "That's a lot of voice samples. Try again in a few minutes." }, 429);
    let clip: Awaited<ReturnType<typeof telnyxVoicePreview>>;
    try {
      clip = await telnyxVoicePreview(url.searchParams.get("voice") ?? "");
    } catch (err) {
      if (ctx.role !== "customer" || err instanceof ValidationError) throw err;
      console.error("[voice preview]", (err as Error).message);
      return json({ error: "That voice sample isn't available right now. Try again in a moment." }, 502);
    }
    return new Response(new Blob([new Uint8Array(clip.body)], { type: clip.type }), { headers: { "Content-Type": clip.type, "Cache-Control": "private, max-age=86400" } });
  }

  // What the browser test call needs: Telnyx's agent id, or Vapi's public key and assistant id. Checked against
  // the phone service first (see each engine's webCall), and never allowed to hang: a clear answer within 12 seconds.
  // Before the business-user gate too: a business tests its own receptionist (access is checked by clientAccessFor).
  const webCall = path.match(/^\/api\/clients\/([a-f0-9-]{36})\/web-call$/);
  if (webCall && method === "GET") {
    const found = await clientAccessFor(ctx, orgId, webCall[1]);
    if (!found) return json({ error: "That business isn't shared with you." }, 404);
    if (found.orgId !== orgId) enterOrg(found.orgId);
    try {
      return json(await withinSeconds(12, "The phone service took too long to answer. Try the test call again in a moment.", () => voiceFor(found.client).webCall(found.client.assistantId)));
    } catch (err) {
      if (ctx.role !== "customer" || err instanceof ValidationError) throw err;
      console.error("[web call]", (err as Error).message);
      return json({ error: "The test call can't start right now. Try again in a moment." }, 502);
    }
  }

  // An older receptionist with browser calls off: the Test call button switches them on here (a GET never changes anything).
  const webCallOn = path.match(/^\/api\/clients\/([a-f0-9-]{36})\/web-call\/enable$/);
  if (webCallOn && method === "POST") {
    if (ctx.role === "customer") return json({ error: "This test call needs one more switch turned on by your agency. Ask them to open the receptionist and try again." }, 403);
    const found = await clientAccessFor(ctx, orgId, webCallOn[1]);
    if (!found) return json({ error: "That business isn't shared with you." }, 404);
    if (found.orgId !== orgId) enterOrg(found.orgId);
    const voice = voiceFor(found.client);
    await withinSeconds(12, "The phone service took too long to answer. Try the test call again in a moment.", async () => { await voice.enableWebCall?.(found.client.assistantId); });
    return json({ ok: true });
  }

  if (ctx.role === "customer") return json({ error: "Not allowed." }, 403);

  // Logo and background: for this team's own screens...
  const upload = async () => {
    if (Number(req.headers.get("content-length") ?? 0) > 2_000_000) throw new ValidationError("That image is too big.");
    return new Uint8Array(await req.arrayBuffer());
  };
  if (path === "/api/org/brand") {
    if (method === "GET") return json(await ownBrand({ orgId, clientId: null }));
    if (method === "PUT") {
      await changeBrand(ctx, { orgId, clientId: null }, await body(req));
      return json(await ownBrand({ orgId, clientId: null }));
    }
  }
  const orgBrandUp = path.match(/^\/api\/org\/brand\/(logo|background)$/);
  if (orgBrandUp && method === "POST") {
    await uploadAsset(ctx, { orgId, clientId: null }, orgBrandUp[1] as "logo" | "background", await upload());
    return json(await ownBrand({ orgId, clientId: null }), 201);
  }
  // ...and per business, for that business's customer dashboard.
  const clientBrand = path.match(/^\/api\/clients\/([a-f0-9-]{36})\/brand(?:\/(logo|background))?$/);
  if (clientBrand) {
    const owned = await getOrgClient(orgId, clientBrand[1]);
    if (!owned) return json({ error: "That receptionist no longer exists." }, 404);
    const scope = { orgId, clientId: owned.id };
    if (!clientBrand[2] && method === "GET") return json(await ownBrand(scope));
    if (!clientBrand[2] && method === "PUT") {
      await changeBrand(ctx, scope, await body(req));
      return json(await ownBrand(scope));
    }
    if (clientBrand[2] && method === "POST") {
      await uploadAsset(ctx, scope, clientBrand[2] as "logo" | "background", await upload());
      return json(await ownBrand(scope), 201);
    }
    return json({ error: "Not found" }, 404);
  }

  if (path === "/api/org" && method === "PUT") {
    await renameOrg(ctx, await body(req));
    return json(await account((await sessionFrom(req))!));
  }
  if (path === "/api/team" && method === "GET") return json(await team(ctx));
  if (path === "/api/team/invites" && method === "POST") return json(await invite(ctx, await body(req), appUrl(req)), 201);
  const teamInvite = path.match(/^\/api\/team\/invites\/([a-f0-9]{16})$/);
  if (teamInvite && method === "DELETE") {
    await revokeInvite(ctx, teamInvite[1]);
    return json(await team(ctx));
  }
  const teamReset = path.match(/^\/api\/team\/members\/([a-f0-9-]{36})\/reset-link$/);
  if (teamReset && method === "POST") return json(await memberResetLink(ctx, teamReset[1], appUrl(req)));
  const teamMember = path.match(/^\/api\/team\/members\/([a-f0-9-]{36})$/);
  if (teamMember) {
    if (method === "PUT") {
      await changeRole(ctx, teamMember[1], await body(req));
      return json(await team(ctx));
    }
    if (method === "DELETE") {
      const { userDeleted } = await removeMember(ctx, teamMember[1], await body(req));
      return json({ ...(await team(ctx)), userDeleted });
    }
  }

  if (path === "/api/voices" && method === "GET") return json({ voices: await loadVoices(url.searchParams.get("engine")) });
  if (path === "/api/voice-engines" && method === "GET") return json(await voiceEngines(orgId));
  // Every Vapi receptionist of this agency picks up the current fast setup in one go.
  if (path === "/api/voice-engines/vapi/apply" && method === "POST") {
    requireRole(ctx, "admin");
    const list = (await listClients(orgId)).filter((c) => providerOfClient(c) === "vapi");
    const failed: string[] = [];
    for (const c of list) await syncAssistant(c).catch((err) => failed.push(`${c.settings.businessName}: ${(err as Error).message}`));
    await audit(ctx, "receptionist.voice_settings", { engine: "vapi", count: list.length, failed: failed.length });
    return json({ updated: list.length - failed.length, failed });
  }

  if (path === "/api/public-url" && method === "GET") return json({ url: publicUrl() });

  if (path === "/api/numbers/available" && method === "GET") {
    // Searching shows prices: the platform team, or an agency paying from its own phone account.
    if (!(await canBuyNumbers(ctx))) throw new AuthError("Request a number and we'll set it up.", 403);
    // ?country=AU (the default) or US; ?type= one that country has (AU: mobile, local; US: local, toll_free).
    const { country, type } = searchFor(url.searchParams.get("country"), url.searchParams.get("type"));
    // Local test servers with a pretend phone account: sample numbers, nothing asked of Telnyx.
    if (await pretendAccount(orgId)) return json({ numbers: sampleNumbers(type, country) });
    // Only Telnyx sells numbers here (Vapi receptionists take Twilio numbers), so an agency with
    // Telnyx connected searches Telnyx whatever its default engine.
    const seller = (await connectedEngines(orgId)).includes("telnyx") ? providerById("telnyx") : await voiceForOrg(orgId);
    return json({ numbers: await seller.numbers.search(type, country) });
  }

  // Numbers the agency already owns on its Telnyx account (not answering for any receptionist yet).
  if (path === "/api/numbers/owned" && method === "GET") return json({ numbers: await ownedNumbers(ctx, orgId) });

  // Every number the agency has, with who answers its calls and texts (the Numbers page).
  if (path === "/api/numbers/all" && method === "GET") return json(await allNumbers(ctx, orgId));

  // Twilio: the agency's connected account (optional). Its numbers, and numbers it can buy there.
  if (path === "/api/numbers/twilio" && method === "GET") return json(await twilioNumbers(ctx, orgId));
  if (path === "/api/numbers/twilio/available" && method === "GET") {
    if (!(await canUseTwilio(ctx))) throw new AuthError("Connect your Twilio account under Connections first.", 403);
    const { country, type } = searchFor(url.searchParams.get("country"), url.searchParams.get("type"));
    return json({ numbers: await availableTwilioNumbers(await requireTwilio(orgId), type, country) });
  }

  if (path === "/api/clients") {
    if (method === "GET") return json({ clients: (await listClients(orgId)).map(noMcpSecret) });
    if (method === "POST") {
      const input = await req.json();
      const created = await createClient(orgId, input, { quick: input?.defaultVoice === true });
      await audit(ctx, "receptionist.create", { business: created.settings.businessName }, { clientId: created.id });
      return json({ client: created }, 201);
    }
  }

  const cust = path.match(/^\/api\/clients\/([a-f0-9-]{36})\/(customers(?:\/([a-f0-9-]{36}))?|customer-invites\/([a-f0-9]{16}))$/);
  if (cust) {
    const owned = await getOrgClient(orgId, cust[1]);
    if (!owned) return json({ error: "That receptionist no longer exists." }, 404);
    if (cust[2] === "customers" && method === "GET") return json(await customersFor(owned.id));
    if (cust[2] === "customers" && method === "POST") {
      const result = await inviteCustomer(ctx, owned.id, owned.settings.businessName, await body(req), appUrl(req));
      return json({ ...result, access: await customersFor(owned.id) }, 201);
    }
    if (cust[3] && method === "DELETE") {
      await removeCustomer(ctx, owned.id, cust[3]);
      return json(await customersFor(owned.id));
    }
    if (cust[4] && method === "DELETE") {
      await revokeCustomerInvite(ctx, owned.id, cust[4]);
      return json(await customersFor(owned.id));
    }
    return json({ error: "Not found" }, 404);
  }

  const match = path.match(
    /^\/api\/clients\/([a-f0-9-]{36})(\/calls(?:\/([^/]+)\/messages)?|\/numbers|\/numbers\/(?:owned|attach|detach)|\/number-requests|\/email|\/email\/check|\/texting|\/texting\/choices|\/texting\/number|\/texting\/numbers|\/texting\/test|\/simulator\/texts|\/simulator\/texts\/send|\/simulator\/email|\/booking|\/booking\/test|\/booking\/events\/[a-f0-9-]{36}|\/calendar|\/calendar\/signin\/(?:google|microsoft)|\/connect-link|\/engine|\/voice-settings)?$/,
  );
  if (match) {
    // Another organisation's receptionist looks exactly like one that doesn't exist.
    const client = await getOrgClient(orgId, match[1]);
    if (!client) return json({ error: "That receptionist no longer exists." }, 404);

    if (!match[2]) {
      if (method === "GET") return json({ client: noMcpSecret(client) });
      if (method === "PUT") return json({ client: noMcpSecret(await updateClient(client, await req.json())) });
      if (method === "DELETE") {
        requireRole(ctx, "admin");
        await releaseTextNumber(client);
        if (!isDemo(client.assistantId)) await voiceFor(client).deleteAssistant(client);
        // Its mailbox, calendar, appointments and request log go with it (foreign keys cascade).
        await removeClient(client.id);
        return json({ ok: true });
      }
    } else if (match[2] === "/email") {
      if (method === "GET") return json(await emailStatus(client.id));
      if (method === "PUT") return json(await connectEmail(client.id, await req.json()));
      if (method === "PATCH") return json(await setEmailMode(client.id, await req.json()));
      if (method === "DELETE") {
        await disconnectEmail(client.id);
        return json(await emailStatus(client.id));
      }
    } else if (match[2] === "/email/check") {
      if (method === "POST") return json(await checkEmail(client));
    } else if (match[2] === "/texting") {
      // The Texts switch: its status, and on/off (switching on again is the retry). Telnyx and Vapi (Twilio numbers) both use it.
      if (method === "GET") return json(await textsStatus(client, await engineNumbers(ctx, client)));
      if (method === "PUT") {
        const input = await body(req);
        requireRole(ctx, "admin");
        if (typeof input?.on !== "boolean") throw new ValidationError("Choose on or off.");
        const nums = await engineNumbers(ctx, client);
        const saved = await setTexts(client, input.on, nums);
        await audit(ctx, input.on ? "texts.on" : "texts.off", {}, { clientId: client.id });
        return json(await textsStatus(saved, nums));
      }
      if (method === "POST") {
        if (providerOfClient(client) === "vapi") throw new ValidationError("Telnyx texting isn't used with Vapi. Follow-up texts go out from a Twilio number instead.");
        await enableTexting(client);
        return json(await textingState(client));
      }
    } else if (match[2] === "/texting/choices") {
      if (method === "GET") return json(await textChoices(ctx, orgId, client));
    } else if (match[2] === "/texting/number") {
      // Picks the number this receptionist answers texts on (any voice engine). Calls are not touched.
      if (method === "PUT") {
        const input = await body(req);
        const { choices } = await textChoices(ctx, orgId, client);
        const nums = await engineNumbers(ctx, client);
        const saved = await chooseTextNumber((await getClient(client.id)) ?? client, input, choices, nums);
        await audit(ctx, "texts.number", { number: saved.textNumber?.number ?? "" }, { clientId: client.id });
        return json(await textsStatus(saved, nums));
      }
    } else if (match[2] === "/texting/numbers") {
      if (providerOfClient(client) === "vapi") throw new ValidationError("Telnyx texting isn't used with Vapi. Follow-up texts go out from a Twilio number instead.");
      if (method === "POST") return json(await connectNumberForTexts((await getClient(client.id)) ?? client, await req.json()));
    } else if (match[2] === "/connect-link") {
      if (method === "POST") return json(await createConnectLink(client));
      if (method === "DELETE") {
        await revokeConnectLink(client);
        return json({ ok: true });
      }
    } else if (match[2] === "/booking") {
      if (method === "GET") return json(await bookingState(client));
      if (method === "POST") return json(await bookingState(await setUpBooking(client, await req.json())), 201);
      if (method === "PUT") return json(await bookingState(await changeBooking(client, await req.json())));
      if (method === "DELETE") return json(await bookingState(await removeBooking(client)));
    } else if (match[2].startsWith("/booking/events/")) {
      if (method === "DELETE") {
        await cancelFromDashboard(client, match[2].slice("/booking/events/".length));
        return json(await bookingState(client));
      }
    } else if (match[2] === "/calendar") {
      if (method === "DELETE") {
        await disconnectCalendar(client.id);
        return json(await bookingState(client));
      }
    } else if (match[2].startsWith("/calendar/signin/")) {
      // A link the browser follows, so errors go back to the page rather than as JSON.
      if (method === "GET") {
        const provider = match[2].slice("/calendar/signin/".length) as "google" | "microsoft";
        try {
          return Response.redirect(await dashboardSignInStart(provider, orgId, client), 302);
        } catch (err) {
          return redirectTo(`/admin/clients/${client.id}?error=${encodeURIComponent((err as Error).message)}`);
        }
      }
    } else if (match[2] === "/booking/test") {
      if (method === "POST") {
        if (!client.booking) throw new ValidationError("Set up a calendar first.");
        const date = nextOpenDate(client);
        try {
          return json({ date, result: await availability(client, { date }) });
        } catch (err) {
          if (err instanceof CalendarError) throw new ValidationError(err.message);
          throw err;
        }
      }
    } else if (match[2] === "/texting/test" && providerOfClient(client) === "vapi") {
      // A test text goes out through Telnyx messaging.
      throw new ValidationError("Telnyx texting isn't used with Vapi. Follow-up texts go out from a Twilio number instead.");
    } else if (match[2] === "/simulator/texts") {
      // Vapi receptionists are answered by our own text AI, so the practice chat uses that; Telnyx ones use Telnyx's chat.
      if (method === "POST") return json(providerOfClient(client) === "vapi" ? await startOwnTextSim(client) : await startTextSim(client));
    } else if (match[2] === "/simulator/texts/send") {
      if (method === "POST") return json(providerOfClient(client) === "vapi" ? await sendOwnSimText(client, orgId, await req.json()) : await sendSimText(client, await req.json()));
    } else if (match[2] === "/simulator/email") {
      if (method === "POST") return json(await previewEmail(client, await req.json()));
    } else if (match[2] === "/texting/test") {
      if (method === "POST") return json(await sendTestText(client, await req.json()));
    } else if (match[2] === "/number-requests") {
      if (method === "POST") {
        await createRequest(ctx, client.id, client.settings.businessName, await body(req), appUrl(req));
        // Doesn't ask the carrier: the request is saved either way.
        return json({ requests: await requestsForClient(client.id) }, 201);
      }
    } else if (match[2] === "/voice-settings") {
      // "Apply new voice settings": pushes the current fast Vapi setup (model, voice, turn-taking)
      // to this receptionist's assistant. Saving the receptionist does the same.
      if (method === "POST") {
        requireRole(ctx, "admin");
        if (providerOfClient(client) !== "vapi") throw new ValidationError("This receptionist runs on Telnyx: its voice settings are already current.");
        const next = await syncAssistant(client);
        await audit(ctx, "receptionist.voice_settings", { engine: "vapi" }, { clientId: client.id });
        return json({ ok: true, applied: !isDemo(client.assistantId), client: next });
      }
    } else if (match[2] === "/engine") {
      // "Move to Telnyx" / "Move to Vapi": recreate this receptionist on the other engine.
      if (method === "POST") {
        const to = asProvider((await body(req))?.to);
        const result = await moveEngine(ctx, orgId, client, to);
        return json({ client: result.client, detached: result.detached, ...(await numberState(ctx, result.client).catch(() => ({}))) });
      }
    } else if (match[2] === "/numbers/owned") {
      if (method === "GET") return json({ numbers: await ownedNumbers(ctx, orgId) });
    } else if (match[2] === "/numbers/attach" || match[2] === "/numbers/detach") {
      if (method === "POST") return json(await changeOwnNumber(ctx, orgId, client, match[2] === "/numbers/attach" ? "attach" : "detach", await req.json()));
    } else if (match[2] === "/numbers") {
      if (method === "GET") return json(await numberState(ctx, client));
      if (method === "POST") {
        // Numbers cost money every month. On the platform's account, agencies ask
        // (number-requests) and the platform team buys; on its own account an agency buys.
        const input = (await req.json()) as { source?: unknown; accountSid?: unknown; apiKeySid?: unknown; phoneNumber?: unknown; number?: unknown; confirm?: unknown };
        // A Twilio number on the agency's connected Twilio account: the agency pays Twilio, so it's the
        // agency's owners and admins whatever the phone account behind the voice engine is.
        const fromTwilio = typeof input?.source === "string" && input.source.startsWith("twilio") && !input.accountSid && !input.apiKeySid;
        if (fromTwilio) {
          // Numbers match the engine (an agency may run both): Twilio numbers go on Vapi receptionists.
          if (!numberFits(client, "twilio")) throw new ValidationError("Twilio numbers work with the Vapi voice engine. This receptionist runs on Telnyx: give it a Telnyx number, or use Move to Vapi.");
          if (!(await canUseTwilio(ctx))) throw new AuthError("Connect your Twilio account under Connections first. Owners and admins can do that.", 403);
        } else if (!(await canBuyNumbers(ctx))) throw new AuthError("Request a number and we'll set it up.", 403);
        requireRole(ctx, "admin");
        // A demo receptionist (test lab, local test servers): nothing is bought, the number is only recorded.
        if (isDemo(client.assistantId)) {
          const picked = input;
          const number = String(picked.phoneNumber ?? picked.number ?? "");
          checkBuyable(number);
          // A number the agency already has costs nothing new; a purchase needs its confirmation.
          if (input.source !== "twilio" && picked.confirm !== true) throw new ValidationError("Confirm the purchase first.");
          const withNumber = { ...client, phoneNumbers: [...new Set([...(client.phoneNumbers ?? []), number])], numberSources: { ...client.numberSources, [number]: sourceOfAttach(providerOfClient(client), input) }, updatedAt: new Date().toISOString() };
          await saveClient(withNumber);
          if (singleAgency()) await settleRequests(client.id, number);
          await audit(ctx, "number.buy", { number, demo: true }, { clientId: client.id });
          return json({ order: { id: `demo-${number}`, status: "success", requirementsMet: true, phoneNumbers: [number], createdAt: withNumber.updatedAt }, ...(await numberState(ctx, withNumber)) }, 201);
        }
        // Vapi: a number the agency already has is brought over (import); Telnyx: bought.
        const order = await (voiceFor(client).id === "vapi" ? voiceFor(client).numbers.attach(client, input) : voiceFor(client).numbers.buy(client, input));
        await audit(ctx, "number.buy", { number: order.phoneNumbers[0] ?? "" }, { clientId: client.id });
        if (singleAgency() && order.phoneNumbers[0]) await settleRequests(client.id, order.phoneNumbers[0]);
        // Where each number came from, for the receptionist card ("Twilio number", "Telnyx number").
        const source = sourceOfAttach(providerOfClient(client), input);
        const withSources = { ...client, numberSources: { ...client.numberSources, ...Object.fromEntries(order.phoneNumbers.map((n) => [n, source])) } };
        await saveClient(withSources);
        const state = await numberState(ctx, withSources);
        // An Australian mobile switches texts on (unless the owner turned them off): now when it's live,
        // or by itself once approved. The Texts switch on the receptionist's card controls it after that.
        await textsAfterBuy((await getClient(client.id)) ?? client, order).catch((err) => console.error(`[texting ${client.id}]`, err.message));
        return json({ order, ...state }, 201);
      }
    } else if (method === "GET") {
      if (match[3]) return json(await callDetail(client, match[3]));
      return json({ calls: await listCalls(client) });
    }
  }

  return json({ error: "Not found" }, 404);
}

await migrate();
await bootstrapOwner().catch((err) => console.error("[first run] couldn't make the owner account:", err));
await loadPublicUrl();
await loadPlatformSettings();
// The receptionists' booking tools call PUBLIC_URL. If it changed since the last
// start (e.g. moving to the real domain), point Telnyx at the new address.
// A custom domain that isn't live yet (DNS still pending) is not used: hooks point at the Railway address until it answers, then switch.
await probePublicUrl().catch(() => false);
if (process.env.PUBLIC_URL) syncAll().catch((err) => console.error("[startup sync]", err.message));
watchPublicUrl(() => {
  console.log("[public url] the custom domain answers now; re-registering hooks on it");
  syncAll().catch((err) => console.error("[domain sync]", err.message));
});

const HOST = process.env.HOST ?? "127.0.0.1";

Bun.serve({
  port: PORT,
  // 127.0.0.1 on a laptop; 0.0.0.0 inside a container behind a load balancer.
  hostname: HOST,
  // Keep error pages plain: the default development page shows source code and stack traces.
  development: false,
  error() {
    return json({ error: "Something went wrong on the server." }, 500);
  },
  // Bun drops a request after 10 quiet seconds by default. Checking a mailbox and
  // writing several replies takes longer than that.
  idleTimeout: 240,
  async fetch(req, server) {
    try {
      return await route(req, server);
    } catch (err) {
      if (err instanceof ValidationError) return json({ error: err.message }, 400);
      if (err instanceof AuthError) return json({ error: err.message }, err.status);
      if (err instanceof VapiError) {
        console.error(`[vapi ${err.status}] ${err.message}`);
        return json({ error: err.message }, err.status >= 500 ? 502 : 400);
      }
      if (err instanceof TelnyxError) {
        console.error(`[telnyx ${err.status}] ${err.message}`);
        return json({ error: err.message }, err.status >= 500 ? 502 : 400);
      }
      if (err instanceof CalendarError) return json({ error: err.message }, 502);
      if (err instanceof SyntaxError) return json({ error: "Invalid request body." }, 400);
      console.error(err);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
});

// Keep call_log filled from the phone provider (server/callsync.ts).
startCallSync();
// Text-back after calls (server/automations.ts).
startAutomations();
// Vapi receptionists: rewrite the greeting when the business opens or closes (server/voice/vapiHours.ts).
startVapiHours();
startProviderAlerts();
// Health and usage counts to the setup provider, unless the owner turned it off (server/supportSync.ts).
startSupportSync();
startTicketSync();
// The owner's automatic updates, with this agency's own Railway project token (server/autoUpdate.ts).
startAutoUpdate();
// A daily backup of this agency's own database (and the transcript clean-up), kept on its volume (server/backup.ts).
startBackups();
// Account emails that failed on every sender are tried again (server/mailer.ts).
startOutbox();

// Every ten minutes, receptionists with numbers waiting for approval are asked again, so a number that goes live
// shows as live and starts texting even when nobody has the page open (server/numberSync.ts).
startNumberSync(async (client, orgId) => {
  const ctx = { tokenHash: "", user: { id: "", email: "", name: "", platformAdmin: false }, org: { id: orgId, name: "" }, role: "owner" } as Ctx;
  const { numbers, pending } = await runAsOrg(orgId, () => voiceFor(client).numbers.state(ctx, client));
  return { numbers, pending };
});

// Check every connected mailbox once a minute. One at a time, so a slow mail
// server can't pile up connections.
let checking = false;
setInterval(async () => {
  if (checking) return;
  checking = true;
  try {
    for (const id of await connectedClientIds()) {
      const client = await getClient(id);
      if (!client) continue;
      const orgId = await orgOfClient(id);
      if (orgId && (await isSuspended(orgId))) continue;
      await runAsOrg(orgId, () => checkEmail(client)).catch((err) => console.error(`[email ${id}]`, err));
    }
  } finally {
    checking = false;
  }
}, 60_000);

console.log(
  `Twin Receptionist on http://${HOST}:${PORT} (voice engine ${installProvider()}; ${
    ownKeyInstall() ? "no install phone key: the agency connects its own in Connections" : `Telnyx key ${hasKey() ? "loaded" : "MISSING"}${installProvider() === "vapi" ? `; Vapi key ${process.env.VAPI_API_KEY ? "loaded" : "MISSING"}` : ""}`
  })`,
);
