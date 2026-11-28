import { useEffect, useState } from "react";
import type { NodeId, Size } from "./types";

export type Route =
  | { page: "landing" }
  | { page: "login" }
  | { page: "home"; size?: Size }
  | { page: "machine"; id: NodeId }
  | { page: "connect" };

const IDS: NodeId[] = ["mc", "sub1", "sub2", "sub3", "sub4"];

function parse(hash: string): Route {
  const h = hash.replace(/^#/, "") || "/";
  if (h.startsWith("/login")) return { page: "login" };
  const m = h.match(/^\/app\/machines\/(\w+)/);
  if (m && IDS.includes(m[1] as NodeId)) return { page: "machine", id: m[1] as NodeId };
  const s = h.match(/^\/app\/size\/(BT|MT|ST)/);
  if (s) return { page: "home", size: s[1] as Size };
  if (h.startsWith("/app/connect")) return { page: "connect" };
  if (h.startsWith("/app")) return { page: "home" };
  return { page: "landing" };
}

export function hrefFor(r: Route) {
  switch (r.page) {
    case "landing":
      return "#/";
    case "login":
      return "#/login";
    case "machine":
      return `#/app/machines/${r.id}`;
    case "connect":
      return "#/app/connect";
    case "home":
      return r.size ? `#/app/size/${r.size}` : "#/app";
  }
}

export const routeKey = hrefFor;
export const isApp = (r: Route) => r.page === "home" || r.page === "machine" || r.page === "connect";

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parse(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function go(r: Route) {
  window.location.hash = hrefFor(r);
}
