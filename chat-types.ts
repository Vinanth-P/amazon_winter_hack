import type { Role } from "./model";
export type ChatPerson = { id: string; name: string; role: Role; blocked: boolean };
export type ChatMessage = {
  id: string;
  time: number;
  text: string;
  author: string;
  name: string;
  replyTo?: string;
  mentions?: string[];
  phone?: string;
  photo?: string;
  pin?: { lat: number; lng: number };
  system?: boolean;
};
export type ChatRoom = {
  id: string;
  title: string;
  kind: "group" | "volunteers" | "announcements" | "dm" | "delivery";
  unread: number;
  muted: boolean;
  canSend: boolean;
  last?: ChatMessage;
  members: string[];
  peer?: string;
  runId?: string;
};
export type ChatInbox = {
  me: string;
  people: ChatPerson[];
  rooms: ChatRoom[];
  unread: number;
  rev: number;
  messages?: ChatMessage[];
  reports?: { room: string; reporter: string; message: ChatMessage }[];
};
export type ChatAction = { room: string } & (
  | {
      action: "send";
      text: string;
      op: string;
      mentions?: string[];
      phone?: string;
      photo?: string;
      pin?: { lat: number; lng: number };
      replyTo?: string;
    }
  | { action: "read" | "report"; message: string }
  | { action: "mute"; value: boolean }
  | { action: "block"; person: string; value: boolean }
);
