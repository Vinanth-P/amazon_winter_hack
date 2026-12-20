import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  AtSign,
  Bell,
  BellOff,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  Flag,
  MapPin,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Package,
  Phone,
  Plus,
  Reply,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import type {
  ChatAction,
  ChatInbox,
  ChatMessage,
  ChatRoom,
} from "./chat-types";
import type { Board, Member } from "./model";
import { isStale, type Position } from "./positions";
import { poll } from "./poll";
import { api, groupId } from "./scope";
import { idToken } from "./session";
import "./messages.css";
import { VoiceCall } from "./VoiceCall";

type Props = {
  me: Member;
  board: Board;
  hi: boolean;
  positions?: Position[];
  desktop?: boolean;
  muted?: boolean;
};
const roomIcons = {
  group: Users,
  volunteers: Users,
  dm: MessageCircle,
  announcements: Megaphone,
  delivery: Package,
};
const title = (r: ChatRoom, hi: boolean) =>
  hi
    ? {
        group: "समूह",
        volunteers: "स्वयंसेवक",
        announcements: "घोषणाएँ",
        dm: r.title,
        delivery: r.title,
      }[r.kind]
    : r.title;
const time = (at: number, hi: boolean) =>
  new Date(at).toLocaleString(hi ? "hi-IN" : "en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

class AccessError extends Error {}
async function request(room: string, action?: ChatAction) {
  const token = await idToken();
  if (!token) throw new AccessError();
  const result = await fetch(
    api +
      "/chat" +
      (room && !action ? "?room=" + encodeURIComponent(room) : ""),
    {
      method: action ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        ...(action && { "Content-Type": "application/json" }),
      },
      body: action ? JSON.stringify(action) : undefined,
      signal: AbortSignal.timeout(11000),
      cache: "no-store",
    },
  );
  if ([401, 403, 404].includes(result.status)) throw new AccessError();
  if (!result.ok) throw Error();
  return (await result.json()) as ChatInbox;
}

export function Messages(props: Props) {
  if (props.me.status !== "approved" || !groupId) return null;
  return <Inbox key={groupId + props.me.sub + props.me.v} {...props} />;
}

function Inbox({ me, board, hi, positions, desktop, muted }: Props) {
  const t = (en: string, hindi: string) => (hi ? hindi : en);
  const [open, setOpen] = useState(false);
  const [selected, select] = useState("");
  const [direct, setDirect] = useState(false);
  const [query, search] = useState("");
  const [feed, setFeed] = useState<{ data: ChatInbox; selected: string }>();
  const [offline, setOffline] = useState(false);
  const [feedback, say] = useState("");
  const [toast, setToast] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, refresh] = useState(0);
  const modal = useRef<HTMLDialogElement>(null);
  const seq = useRef(0);
  const current = useRef<ChatInbox>(undefined);
  const data = feed?.data;
  const room = data?.rooms.find((r) => r.id === selected);
  const rows = feed?.selected === selected ? data?.messages : undefined;
  const name = t("Messages", "संदेश");
  function go(id = "") {
    seq.current++;
    setOffline(false);
    say("");
    select(id);
    search("");
  }
  function close() {
    setOpen(false);
    go();
    setToast("");
  }
  useEffect(() => {
    if (open) modal.current?.showModal();
    else modal.current?.close();
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let live = true;
    const timer = poll(
      async () => {
        const version = seq.current;
        try {
          const next = await request(selected);
          if (!live || seq.current !== version) return;
          const before = current.current;
          const arrival =
            before &&
            next.rooms.find(
              (r) =>
                !r.muted &&
                r.unread &&
                (document.hidden || r.id !== selected) &&
                r.last &&
                r.last.author !== next.me &&
                before.rooms.find((p) => p.id === r.id)?.last?.id !== r.last.id,
            );
          if (arrival && !muted) {
            const note = t("New message", "नया संदेश");
            if (!open) setToast(note);
            if (desktop && window.BlanketAndroid) {
              try {
                window.BlanketAndroid.notify("Blanket Run", note);
              } catch {
                /* A denied notification permission must not block chat. */
              }
            } else if (
              desktop &&
              document.hidden &&
              "Notification" in window &&
              Notification.permission === "granted"
            ) {
              try {
                const alert = new Notification("Blanket Run", {
                  body: note,
                  tag: "blanket-messages",
                });
                alert.onclick = () => {
                  window.focus();
                  alert.close();
                };
              } catch {
                /* Badge still works when browser notifications are unavailable. */
              }
            }
          }
          current.current = next;
          setFeed({ data: next, selected });
          setOffline(false);
          if (selected && !next.rooms.some((r) => r.id === selected))
            select("");
        } catch (e) {
          if (!live || seq.current !== version) return;
          if (e instanceof AccessError) {
            setFeed(undefined);
            current.current = undefined;
            if (selected) select("");
          }
          setOffline(true);
          return false;
        }
      },
      open ? 2500 : 12000,
    );
    return () => {
      live = false;
      timer.stop();
    };
  }, [open, selected, reload, desktop, muted, hi]);

  async function post(action: ChatAction) {
    if (saving) return false;
    setSaving(true);
    const ticket = ++seq.current;
    say("");
    try {
      const next = await request(selected, action);
      if (seq.current === ticket) {
        seq.current++;
        current.current = next;
        setFeed({ data: next, selected });
        setOffline(false);
        if (!next.rooms.some((r) => r.id === selected)) select("");
        if (action.action === "report")
          say(t("Report sent to coordinators", "रिपोर्ट समन्वयकों को भेजी गई"));
      }
      return true;
    } catch (e) {
      if (seq.current === ticket) {
        if (e instanceof AccessError) {
          setFeed(undefined);
          select("");
        }
        say(
          t("Could not save. Please try again.", "सहेजा नहीं गया। फिर कोशिश करें।"),
        );
        refresh((n) => n + 1);
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  const recent = rows?.at(-1)?.id;
  useEffect(() => {
    if (!recent || !room?.unread || !open) return;
    const read = () => {
      if (!document.hidden)
        void post({ action: "read", room: room.id, message: recent });
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [recent, room?.unread, open, selected]);

  const filtered = data?.rooms.filter(
    (r) =>
      (direct ? r.kind === "dm" : r.kind !== "dm" || !!r.last || !!r.unread) &&
      title(r, hi).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <button
        type="button"
        className="msgLaunch"
        aria-label={name}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          setToast("");
          setDirect(false);
        }}
      >
        <MessagesSquare />
        {!!data?.unread && <b>{data.unread > 99 ? "99+" : data.unread}</b>}
      </button>
      {createPortal(
        <>
          {toast && !open && (
            <button
              className="msgToast"
              onClick={() => {
                setOpen(true);
                setToast("");
              }}
            >
              <MessagesSquare />
              {toast}
            </button>
          )}
          <dialog
            ref={modal}
            aria-label={name}
            className="msgDialog"
            onCancel={close}
            lang={hi ? "hi" : "en"}
          >
            {open && (
              <>
                <div className="msgHead">
                  {selected ? (
                    <button
                      aria-label={t("All conversations", "सभी बातचीत")}
                      onClick={() => go()}
                    >
                      <ArrowLeft />
                    </button>
                  ) : (
                    <MessagesSquare />
                  )}
                  <div>
                    <h2>{room ? title(room, hi) : name}</h2>
                    <small>{me.groupName}</small>
                  </div>
                  {room && (
                    <button
                      disabled={saving}
                      aria-label={
                        room.muted
                          ? t("Unmute", "आवाज़ चालू करें")
                          : t("Mute", "म्यूट करें")
                      }
                      onClick={() =>
                        post({
                          room: room.id,
                          action: "mute",
                          value: !room.muted,
                        })
                      }
                    >
                      {room.muted ? <BellOff /> : <Bell />}
                    </button>
                  )}
                  <button
                    aria-label={t("Close messages", "संदेश बंद करें")}
                    onClick={close}
                  >
                    <X />
                  </button>
                </div>
                {offline && (
                  <button
                    className="msgStatus"
                    onClick={() => refresh((n) => n + 1)}
                  >
                    <CircleAlert />
                    {t(
                      "Could not refresh · Retry",
                      "अपडेट नहीं हुआ · फिर कोशिश करें",
                    )}
                  </button>
                )}
                {feedback && (
                  <div className="msgStatus" role="status">
                    {feedback}
                  </div>
                )}
                {!selected ? (
                  <>
                    <div className="msgTabs">
                      <button
                        aria-pressed={!direct}
                        onClick={() => {
                          search("");
                          setDirect(false);
                        }}
                      >
                        {t("Conversations", "बातचीत")}
                      </button>
                      <button
                        aria-pressed={direct}
                        onClick={() => {
                          search("");
                          setDirect(true);
                        }}
                      >
                        {t("Direct messages", "निजी संदेश")}
                      </button>
                    </div>
                    <label className="msgSearch">
                      <Search />
                      <input
                        type="search"
                        value={query}
                        aria-label={t("Search conversations", "बातचीत खोजें")}
                        placeholder={
                          direct
                            ? t("Find a member", "सदस्य खोजें")
                            : t("Find a conversation", "बातचीत खोजें")
                        }
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    <div className="msgList">
                      {filtered?.map((r) => {
                        const Icon = roomIcons[r.kind];
                        const person = data?.people.find(
                          (p) => p.id === r.peer,
                        );
                        return (
                          <button
                            key={r.id}
                            data-kind={r.kind}
                            aria-label={title(r, hi)}
                            onClick={() => go(r.id)}
                          >
                            <span className="msgAvatar">
                              <Icon />
                            </span>
                            <span className="msgText">
                              <strong>{title(r, hi)}</strong>
                              <small>
                                {person?.blocked
                                  ? t("Blocked", "ब्लॉक किया गया")
                                  : r.last
                                    ? r.last.text || t("Attachment", "संलग्नक")
                                    : person?.role ||
                                      (r.kind === "announcements"
                                        ? t(
                                            "Coordinator updates",
                                            "समन्वयक के अपडेट",
                                          )
                                        : t("Open conversation", "बातचीत खोलें"))}
                              </small>
                            </span>
                            {r.muted && <BellOff />}
                            {r.unread ? <b>{r.unread}</b> : <ChevronRight />}
                          </button>
                        );
                      })}
                      {filtered?.length === 0 && (
                        <p>
                          {t(
                            "No matching conversations",
                            "कोई बातचीत नहीं मिली",
                          )}
                        </p>
                      )}
                      {!data && !offline && (
                        <p>{t("Loading messages…", "संदेश लोड हो रहे हैं…")}</p>
                      )}
                      {!direct && !!data?.reports?.length && (
                        <details>
                          <summary>
                            {t("Reports", "रिपोर्ट")} ({data.reports.length})
                          </summary>
                          {data.reports.map((r, i) => (
                            <p key={i}>
                              <b>{r.message.name}</b> · {r.message.text}
                            </p>
                          ))}
                        </details>
                      )}
                    </div>
                  </>
                ) : (
                  room &&
                  data && (
                    <Thread
                      key={selected}
                      {...{
                        room,
                        data,
                        rows,
                        board,
                        positions,
                        hi,
                        post,
                        saving,
                      }}
                    />
                  )
                )}
              </>
            )}
          </dialog>
        </>,
        document.body,
      )}
    </>
  );
}

async function thumbnail(file: File) {
  if (
    !/^image\/(jpeg|png|webp)$/.test(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    // Re-encode the pixels only. EXIF metadata, including location, stays on the device.
    for (const edge of [500, 360, 260, 160]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.68);
      if (jpeg.length <= 24576) return jpeg;
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}

function Thread({
  room,
  data,
  rows,
  board,
  positions,
  hi,
  post,
  saving,
}: Pick<Props, "board" | "hi" | "positions"> & {
  room: ChatRoom;
  data: ChatInbox;
  rows?: ChatMessage[];
  post: (action: ChatAction) => Promise<boolean>;
  saving: boolean;
}) {
  const t = (en: string, hindi: string) => (hi ? hindi : en);
  const [draft, write] = useState("");
  const [reply, setReply] = useState<ChatMessage>();
  const [pin, setPin] = useState<ChatMessage["pin"]>();
  const [photo, setPhoto] = useState("");
  const [phone, setPhone] = useState("");
  const [mentions, mention] = useState<string[]>([]);
  const [menu, show] = useState<"tools" | "mention" | "phone">();
  const [warning, warn] = useState("");
  const [waiting, wait] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const retry = useRef({ key: "", op: "" });
  const follow = useRef(true);
  const peer = data.people.find((p) => p.id === room.peer);
  const bundle = board.bundles.find(
    (b) => b.id === board.runs.find((r) => r.id === room.runId)?.b,
  );
  const pos = positions?.find((p) => p.runId === room.runId && !isStale(p.at));
  const members = data.people.filter(
    (p) => room.members.includes(p.id) && !p.blocked && p.id !== data.me,
  );
  useEffect(() => {
    const el = list.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [rows?.at(-1)?.id]);
  async function attach(file: File) {
    show(undefined);
    wait(true);
    warn("");
    try {
      setPhoto(await thumbnail(file));
    } catch {
      warn(
        t(
          "Try a smaller JPEG, PNG or WebP.",
          "छोटी JPEG, PNG या WebP फ़ाइल चुनें।",
        ),
      );
    } finally {
      wait(false);
    }
  }
  function locate() {
    show(undefined);
    wait(true);
    warn("");
    const fail = () => {
      wait(false);
      warn(
        t(
          "Could not locate you. Check location access.",
          "स्थान नहीं मिला। अनुमति जाँचें।",
        ),
      );
    };
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (coords.accuracy > 75) return fail();
        setPin({
          lat: +coords.latitude.toFixed(5),
          lng: +coords.longitude.toFixed(5),
        });
        wait(false);
      },
      fail,
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }
  const sendable =
    !!(draft.trim() || photo || phone || pin) &&
    (!phone || /^(?:\+91)?\d{10}$/.test(phone));
  async function send() {
    if (!sendable || waiting || saving) return;
    const message = {
      room: room.id,
      text: draft.trim(),
      replyTo: reply?.id,
      pin,
      photo: photo || undefined,
      phone: phone || undefined,
      mentions: mentions.filter((id) =>
        members.some((p) => p.id === id && draft.includes("@" + p.name)),
      ),
    };
    const key = JSON.stringify(message);
    if (retry.current.key !== key)
      retry.current = { key, op: crypto.randomUUID() };
    follow.current = true;
    if (await post({ action: "send", ...message, op: retry.current.op })) {
      retry.current.key = "";
      write("");
      setReply(undefined);
      setPin(undefined);
      setPhoto("");
      setPhone("");
      mention([]);
      show(undefined);
      warn("");
      input.current?.focus();
    }
  }

  return (
    <>
      <div className="msgMeta">
        {peer ? (
          <>
            {room.canSend && room.peer && (
              <VoiceCall peer={room.peer} hi={hi} />
            )}
            <button
              disabled={saving}
              onClick={() => {
                if (
                  peer.blocked ||
                  confirm(
                    t("Block messages from ", "इनके संदेश ब्लॉक करें · ") +
                      peer.name +
                      "?",
                  )
                )
                  void post({
                    action: "block",
                    room: room.id,
                    person: peer.id,
                    value: !peer.blocked,
                  });
              }}
            >
              {peer.blocked ? t("Unblock", "अनब्लॉक करें") : t("Block", "ब्लॉक करें")}
            </button>
          </>
        ) : (
          <>
            <Users />
            {room.members.length} {t("members", "सदस्य")}
            {bundle && <span> · {bundle.state}</span>}
            {pos?.minutes != null && (
              <span>
                {" "}
                · ~{pos.minutes} {t("min", "मिनट")}
              </span>
            )}
          </>
        )}
      </div>
      <div
        ref={list}
        className="msgLog"
        role="log"
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current =
            el.scrollHeight - el.clientHeight - el.scrollTop < 75;
        }}
      >
        {!rows && <p>{t("Loading…", "लोड हो रहा है…")}</p>}
        {rows?.length === 0 && (
          <p>{t("No messages yet", "अभी कोई संदेश नहीं है")}</p>
        )}
        {rows?.map((m) => {
          const mine = m.author === data.me;
          const parent = rows.find((p) => p.id === m.replyTo);
          if (m.system)
            return (
              <p key={m.id} className="msgEvent">
                {m.text} · {time(m.time, hi)}
              </p>
            );
          return (
            <article key={m.id} className={mine ? "msgMine" : ""}>
              <b>{mine ? t("You", "आप") : m.name}</b>
              {m.mentions?.includes(data.me) && (
                <small> · {t("Mentioned you", "आपका ज़िक्र")}</small>
              )}
              {parent && (
                <blockquote>
                  {parent.name} · {parent.text || t("Attachment", "संलग्नक")}
                </blockquote>
              )}
              {m.photo && (
                <img
                  src={m.photo}
                  alt={t("Shared photo", "साझा की गई तस्वीर")}
                  onLoad={() => {
                    if (follow.current && list.current)
                      list.current.scrollTop = list.current.scrollHeight;
                  }}
                />
              )}
              {m.text && <div dir="auto">{m.text}</div>}
              {m.pin && (
                <a
                  href={
                    "https://www.google.com/maps/search/?api=1&query=" +
                    m.pin.lat +
                    "," +
                    m.pin.lng
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  <MapPin />
                  {t("Open shared pin", "स्थान देखें")}
                </a>
              )}
              {m.phone && (
                <a href={"tel:" + m.phone}>
                  <Phone />
                  {m.phone}
                </a>
              )}
              <div className="msgFoot">
                <time dateTime={new Date(m.time).toISOString()}>
                  {time(m.time, hi)}
                </time>
                {mine && <Check aria-label={t("Sent", "भेजा गया")} />}
                {room.canSend && (
                  <button
                    aria-label={t("Reply", "उत्तर दें")}
                    onClick={() => {
                      setReply(m);
                      input.current?.focus();
                    }}
                  >
                    <Reply />
                  </button>
                )}
                {!mine && (
                  <button
                    aria-label={t("Report message", "शिकायत करें")}
                    disabled={saving}
                    onClick={() => {
                      if (
                        confirm(
                          t(
                            "Share this message text with coordinators for review?",
                            "समीक्षा के लिए यह संदेश समन्वयकों को भेजें?",
                          ),
                        )
                      )
                        void post({
                          room: room.id,
                          action: "report",
                          message: m.id,
                        });
                    }}
                  >
                    <Flag />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {room.canSend ? (
        <form
          className="msgCompose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <fieldset disabled={saving || waiting}>
            {warning && <small role="alert">{warning}</small>}
            {reply && (
              <button
                className="msgCrop"
                type="button"
                onClick={() => setReply(undefined)}
              >
                <Reply />
                <span>
                  {reply.name} · {reply.text}
                </span>
                <X />
              </button>
            )}
            {pin && (
              <button type="button" onClick={() => setPin(undefined)}>
                <MapPin />
                {t("Share once", "एक बार साझा करें")} · {pin.lat}, {pin.lng}
                <X />
              </button>
            )}
            {photo && (
              <button
                type="button"
                aria-label={t("Remove photo", "तस्वीर हटाएँ")}
                onClick={() => setPhoto("")}
              >
                <img src={photo} alt="" />
                <X />
              </button>
            )}
            {menu === "tools" && (
              <div className="msgTools">
                <button type="button" onClick={() => show("mention")}>
                  <AtSign />
                  {t("Mention", "ज़िक्र")}
                </button>
                <button type="button" onClick={() => picker.current?.click()}>
                  <Camera />
                  {t("Photo", "तस्वीर")}
                </button>
                <button type="button" onClick={locate}>
                  <MapPin />
                  {t("My location", "मेरा स्थान")}
                </button>
                {peer && (
                  <button type="button" onClick={() => show("phone")}>
                    <Phone />
                    {t("Share number", "नंबर साझा करें")}
                  </button>
                )}
              </div>
            )}
            {menu === "mention" && (
              <div className="msgTools">
                {!members.length && (
                  <small>{t("No other members", "अन्य सदस्य नहीं हैं")}</small>
                )}
                {members.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    disabled={
                      mentions.length >= 10 ||
                      draft.length + p.name.length + 3 > 600
                    }
                    onClick={() => {
                      mention([...new Set([...mentions, p.id])]);
                      write((draft + " @" + p.name + " ").trimStart());
                      show(undefined);
                      input.current?.focus();
                    }}
                  >
                    @{p.name}
                  </button>
                ))}
              </div>
            )}
            {(menu === "phone" || phone) && (
              <label className="msgPhone">
                <input
                  type="tel"
                  aria-label={t("My phone", "मेरा फ़ोन")}
                  placeholder={t(
                    "Share my 10-digit number",
                    "मेरा 10 अंकों का नंबर",
                  )}
                  value={phone}
                  maxLength={13}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={t("Remove phone", "नंबर हटाएँ")}
                  onClick={() => {
                    setPhone("");
                    show(undefined);
                  }}
                >
                  <X />
                </button>
              </label>
            )}
            <input
              hidden
              ref={picker}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void attach(f);
                e.target.value = "";
              }}
            />
            {waiting && (
              <small role="status">
                {t("Preparing attachment…", "संलग्नक तैयार हो रहा है…")}
              </small>
            )}
            <div className="msgEntry">
              <button
                type="button"
                aria-label={t(
                  "Add attachment or mention",
                  "संलग्न करें या ज़िक्र करें",
                )}
                aria-expanded={!!menu}
                onClick={() => show(menu ? undefined : "tools")}
              >
                {menu ? <X /> : <Plus />}
              </button>
              <textarea
                aria-label={t("Message", "संदेश")}
                rows={1}
                placeholder={t("Write a message", "संदेश लिखें")}
                value={draft}
                ref={input}
                maxLength={600}
                onChange={(e) => write(e.target.value)}
              />
              <button
                type="submit"
                disabled={!sendable}
                aria-label={t("Send message", "संदेश भेजें")}
              >
                <Send />
              </button>
            </div>
          </fieldset>
        </form>
      ) : (
        <div className="msgStatus">
          {room.kind === "announcements"
            ? t("Only coordinators can post", "केवल समन्वयक लिख सकते हैं")
            : t("Read only", "केवल पढ़ें")}
        </div>
      )}
    </>
  );
}
