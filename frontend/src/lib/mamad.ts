import { api, ApiError } from "../api/client";
import type { PublicBoard } from "../api/types";
import { isTogether } from "./together";

/**
 * The shelter boards (ממ"ד): "mamad-1" and on, where the big board's id is its
 * date. They belong to no day, like MAMAD in backend/app/boards.py.
 */
export const isMamad = (id: string) => /^mamad-\d+$/.test(id);

export const MAMAD_SLOGAN = "יחד ננצח";

const held = new Map<string, Promise<PublicBoard>>();

/**
 * A board from the server; a shelter board, or a room's, is kept once it came. Reception in a
 * shelter is poor, so they're all fetched ahead (preloadMamad), and moving
 * between them needs no network while the page stays open. Nor does going back to
 * a day's board that was already here.
 */
export function loadBoard(id: string): Promise<PublicBoard> {
  // a day's board is asked for each time; the copy is for when it can't be
  if (!isMamad(id) && !isTogether(id)) {
    const copy = held.get(id), now = api.board(id);
    now.then(() => held.set(id, now), () => {});
    return copy ? now.catch(e => { if (e instanceof ApiError) throw e; return copy; }) : now;
  }
  let board = held.get(id);
  if (!board) {
    board = api.board(id);
    held.set(id, board);
    board.catch(() => held.delete(id));        // it didn't come: the next ask tries again
  }
  return board;
}

export function preloadMamad(ids: string[]) {
  for (const id of ids) loadBoard(id).catch(() => {});
}
