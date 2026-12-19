const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const requested = params.get("group");
export const invalidGroup = requested !== null && !/^[a-f0-9]{32}$/.test(requested);
export const groupId = invalidGroup ? "" : requested ?? "";
export const baseApi = import.meta.env?.VITE_API || "/api";
export const api = groupId ? baseApi + "/g/" + groupId : baseApi;

export function groupUrl(id: string, query = "") {
  const url = new URL(location.pathname, location.origin);
  url.search = query;
  if (id) url.searchParams.set("group", id);
  return url.href;
}
