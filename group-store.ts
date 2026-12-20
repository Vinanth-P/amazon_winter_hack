import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { GetCommand, TransactWriteCommand, type DynamoDBDocumentClient, type TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import { displayName, Refused, type Claims } from "./auth";
import type { People, Person, ServiceArea } from "./model";

type Scope = { id: string; peopleVersion?: number; area?: ServiceArea; areaVersion?: number };
export const scope = new AsyncLocalStorage<Scope | undefined>();
export function key(pk: string, id = scope.getStore()?.id) {
  return { pk: id ? "group#" + id + "#" + pk : pk };
}

const token = () => randomBytes(16).toString("hex");
const inviteKey = (code: string) => ({ pk: "invite#" + createHash("sha256").update(code).digest("hex") });
const invalid = "This invitation is invalid, expired or revoked.";
type Writes = NonNullable<TransactWriteCommandInput["TransactItems"]>;

export function groupStore(db: DynamoDBDocumentClient, TableName: string) {
  const read = async (Key: { pk: string }) =>
    (await db.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;
  const index = (sub: string, id: string) => ({
    Update: {
      TableName, Key: { pk: "groups#" + sub },
      UpdateExpression: "ADD groupIds :ids",
      ExpressionAttributeValues: { ":ids": new Set([id]) },
    },
  });
  async function write(items: Writes) {
    try {
      await db.send(new TransactWriteCommand({ TransactItems: items }));
      return true;
    } catch (e: any) {
      if (e.name !== "TransactionCanceledException") throw e;
      return false;
    }
  }
  async function list(sub: string) {
    const ids: Set<string> = (await read({ pk: "groups#" + sub }))?.groupIds ?? new Set();
    const groups = await Promise.all(Array.from(ids, async id => {
      const [meta, people] = await Promise.all([read(key("meta", id)), read(key("people", id))]);
      const p: Person = people?.data[sub];
      if (meta && p) return { id, name: meta.name, area: meta.area, role: p.role, status: p.status, owner: !!p.owner };
    }));
    return { groups: groups.filter(Boolean) };
  }
  async function create(c: Claims, x: any, area?: ServiceArea) {
    const name = typeof x.name === "string" ? x.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 80) throw Error("Enter a group name up to 80 characters");
    const id = token();
    const owner: Person = {
      name: displayName({}, c), email: c.email, owner: true,
      role: "Coordinator", status: "approved", v: 1,
    };
    if (x.op !== undefined && (typeof x.op !== "string" || !/^[\w-]{8,64}$/.test(x.op)))
      throw Error("Invalid operation ID");
    const op = { pk: "create#" + c.sub + "#" + (x.op ?? id) };
    const put = (Item: Record<string, unknown>) => ({
      Put: { TableName, Item, ConditionExpression: "attribute_not_exists(pk)" },
    });
    for (let i = 0; i < 8; i++) {
      if (await write([
        put({ ...op, id, name, expiresAt: Math.floor(Date.now() / 1000) + 86400 }),
        put({ ...key("meta", id), name, generation: 0, ...(area && { area, areaVersion: 1 }) }),
        put({ ...key("people", id), data: { [c.sub]: owner }, v: 1 }),
        index(c.sub, id),
      ])) return { id, name };
      const old = await read(op);
      if (old && old.name === name) return { id: old.id, name };
      if (old) throw Error("Operation ID already used");
      await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 50));
    }
    throw Error("Busy. Retry shortly.");
  }

  async function join(c: Claims, x: any) {
    const code = typeof x.code === "string" ? x.code.trim().toLowerCase() : "";
    if (!/^[a-f0-9]{32}$/.test(code)) throw Error(invalid);
    const role = x.role;
    if (role !== "Volunteer" && role !== "Shelter") throw Error("Choose volunteer or shelter");
    const shelter = typeof x.shelter === "string" ? x.shelter.trim() : "";
    if (role === "Shelter" && (!shelter || shelter.length > 100))
      throw Error("Enter the shelter name, up to 100 characters");
    const grant = await read(inviteKey(code));
    if (!grant || grant.until <= Date.now()) throw Error(invalid);
    const id: string = grant.id;
    for (let i = 0; i < 20; i++) {
      const [meta, row] = await Promise.all([read(key("meta", id)), read(key("people", id))]);
      if (!meta || meta.generation !== grant.generation || !row || grant.until <= Date.now()) throw Error(invalid);
      const people: People = row.data;
      const previous = people[c.sub];
      if (previous?.status === "suspended") throw new Refused("Your access is suspended");
      const group = { id, name: meta.name };
      if (previous && previous.status !== "rejected") return group;
      const applicant: Person = {
        name: previous?.name ?? displayName(people, c), email: c.email, role, status: "pending",
        v: previous ? previous.v + 1 : 0,
        ...(role === "Shelter" && { requestedShelter: shelter }),
      };
      if (await write([
        generationCheck(grant.generation, id),
        { Put: {
          TableName, Item: { ...key("people", id), data: { ...people, [c.sub]: applicant }, v: row.v + 1 },
          ConditionExpression: "v = :v", ExpressionAttributeValues: { ":v": row.v },
        } },
        index(c.sub, id),
      ])) return group;
      await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 50));
    }
    throw Error("Busy. Retry shortly.");
  }

  function generationCheck(generation: number, id?: string) {
    return { ConditionCheck: {
      TableName, Key: key("meta", id),
      ConditionExpression: "generation = :g", ExpressionAttributeValues: { ":g": generation },
    } };
  }
  function membershipCheck() {
    const v = scope.getStore()?.peopleVersion;
    if (v === undefined) return [];
    return [{ ConditionCheck: {
      TableName, Key: key("people"),
      ConditionExpression: "v = :v", ExpressionAttributeValues: { ":v": v },
    } }];
  }
  // A concurrent area change must not admit an out-of-area place or report.
  function areaCheck() {
    const group = scope.getStore();
    if (!group) return [];
    return [{ ConditionCheck: {
      TableName, Key: key("meta"),
      ...(group.areaVersion
        ? { ConditionExpression: "areaVersion = :v", ExpressionAttributeValues: { ":v": group.areaVersion } }
        : { ConditionExpression: "attribute_not_exists(areaVersion)" }),
    } }];
  }
  async function setArea(area: ServiceArea, boardRev: number) {
    const condition = areaCheck()[0].ConditionCheck;
    if (!await write([
      ...membershipCheck(),
      // Readers poll by revision. Publish the safe area label and revision
      // together so an open guest page sees a radius edit without a reload.
      { Update: {
        TableName, Key: key("board"), ConditionExpression: "#data.rev = :rev",
        UpdateExpression: "SET #data.rev = :next, #data.#area = :summary",
        ExpressionAttributeNames: { "#data": "data", "#area": "area" },
        ExpressionAttributeValues: {
          ":rev": boardRev, ":next": boardRev + 1, ":summary": { name: area.name, radiusKm: area.radiusKm },
        },
      } },
      { Update: {
        ...condition, UpdateExpression: "SET #area = :area ADD areaVersion :one",
        ExpressionAttributeNames: { "#area": "area" },
        ExpressionAttributeValues: { ...("ExpressionAttributeValues" in condition ? condition.ExpressionAttributeValues : {}), ":area": area, ":one": 1 },
      } },
    ])) throw Error("The group changed. Reload and try again.");
    return { area };
  }
  async function invites(generation: number, revoke: boolean, hours: number) {
    const items: Writes = membershipCheck();
    if (revoke) {
      items.push({ Update: {
        TableName, Key: key("meta"), UpdateExpression: "ADD generation :one",
        ExpressionAttributeValues: { ":one": 1 },
      } });
      if (await write(items)) return { ok: true };
    } else {
      if (!Number.isInteger(hours) || hours < 1 || hours > 720)
        throw Error("Choose a duration between 1 and 720 hours");
      const code = token(), expiresAt = Date.now() + hours * 3600000;
      items.push(generationCheck(generation), { Put: {
        TableName, ConditionExpression: "attribute_not_exists(pk)",
        Item: {
          ...inviteKey(code), id: scope.getStore()!.id, generation,
          until: expiresAt, expiresAt: Math.ceil(expiresAt / 1000),
        },
      } });
      if (await write(items)) return { code, expiresAt };
    }
    throw Error("This changed. Refresh and try again.");
  }
  return { list, create, join, invites, membershipCheck, areaCheck, setArea };
}
