// Real photographs (Unsplash photographers via picsum.photos, free to use). Hotlinked, nothing stored in the repo.
import type { NodeId } from "./types";

const pic = (id: number, w: number, h: number) => `https://picsum.photos/id/${id}/${w}/${h}`;

/** Landscape behind the Overview greeting. */
export const HERO_PHOTO = pic(1018, 1800, 500);

/** Desk / laptop cover photo for each machine page. */
export const MACHINE_PHOTO: Record<NodeId, string> = {
  mc: pic(0, 1600, 420),
  sub1: pic(1, 1600, 420),
  sub2: pic(2, 1600, 420),
  sub3: pic(3, 1600, 420),
  sub4: pic(6, 1600, 420),
};

export const CONNECT_PHOTO = pic(1015, 1600, 420);
