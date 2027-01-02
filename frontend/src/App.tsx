import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api/client";
import { Loader } from "./components";
import type { DaysResponse, User } from "./api/types";
import { AccountModal } from "./features/AccountModal";
import { ArchiveModal } from "./features/ArchiveModal";
import { AwardModal } from "./features/Award";
import { Board, boardVars } from "./features/Board";
import { DefinitionModal } from "./features/DefinitionModal";
import { FinishModal } from "./features/FinishModal";
import { HelpModal } from "./features/HelpModal";
import { introName, IntroModal, type Intro } from "./features/IntroModal";
import { LeaderboardModal } from "./features/LeaderboardModal";
import { ArchivePill, DailyPill, LeadersPill, Masthead, News, SharePill, TodayPill } from "./features/Masthead";
import { MamadModal, MamadStrip, MamadWelcome } from "./features/Mamad";
import { MiniModal } from "./features/MiniModal";
import { Readout } from "./features/Readout";
import { Score } from "./features/Score";
import { SpinButton } from "./features/SpinButton";
import { Tutorial } from "./features/Tutorial";
import { useWordSort, WordsModal, WordsPanel, type GiftOffer } from "./features/WordsModal";
import { useDayStats } from "./hooks/useDayStats";
import { useSkin } from "./hooks/useSkin";
import { HANUKKAH, hanukkahSolved } from "./lib/hanukkah";
import { useMedia } from "./hooks/useMedia";
import { useSpin } from "./hooks/useSpin";
import { useSwipe } from "./hooks/useSwipe";
import { withFinal } from "./lib/hebrew";
import { isMamad, loadBoard, MAMAD_SLOGAN, preloadMamad } from "./lib/mamad";
import { boardDate, isMini } from "./lib/mini";
import { HINTS, letterFraction, openHints, rankFor } from "./lib/scoring";
import { hasSeen, markSeen } from "./lib/seen";
import { shareText } from "./lib/share";
import { RoomModal, RoomPlayers, RoomStrip, RoomTable } from "./features/Room";
import { backFromLogin, forgetLogin, invited, isTogether, leaveForLogin } from "./lib/together";
import { useTheirFinds } from "./hooks/useTheirFinds";
import { useRoom, type RoomControl } from "./state/useRoom";
import { ReportModal } from "./features/ReportModal";
import { ShareModal } from "./features/ShareModal";
import { shortDate, weekday } from "./lib/dates";
import { bootAuth, type AuthState } from "./state/auth";
import { progressStore } from "./state/progressStore";
import type { ReportTarget } from "./state/reports";
import { useGame, type Game } from "./state/useGame";
import "./App.css";

/** Where the word list moves out of the modal and beside the board. The only copy:
    App.css styles the wide layout from the `wide` class this sets. */
const WIDE_QUERY = "(min-width: 1100px)";
/** Where the row under the board can't fit "back to today" beside share and the
    archive with their words, so those two go round. */
const NARROW_QUERY = "(max-width: 420px)";

/** Which board the player was on: ריבועוני ("mini") or the big one. Kept, so a
    reload, or the page coming back from a login started at ריבועוני, opens it again. */
type Mode = "daily" | "mini";
const MODE_KEY = "ribuon:mode";
function savedMode(): Mode {
  try { return localStorage.getItem(MODE_KEY) === "mini" ? "mini" : "daily"; } catch { return "daily"; }
}
function saveMode(mode: Mode) {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* private mode etc. */ }
}

export default function App() {
  const [days, setDays] = useState<DaysResponse | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [mode, setModeState] = useState<Mode>(savedMode);
  const setMode = useCallback((m: Mode) => { saveMode(m); setModeState(m); }, []);

  useEffect(() => {
    // finish a login the page came back from, then merge server progress (the
    // account's, once logged in) into local storage before the first board shows
    const synced = bootAuth().then(a => { setAuth(a); return a.settled ? progressStore.sync() : undefined; });
    Promise.all([api.days(), synced])
      .then(([d]) => { setDays(d); setDate(d.days.at(-1)?.date ?? null); })
      .catch(() => setLoadError(true));
  }, []);

  // a tab left open past midnight learns the new day: what's today, and the new board in the archive
  const refreshDays = useCallback(() => { api.days().then(setDays, () => {}); }, []);
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === "visible") refreshDays(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refreshDays]);

  // the shelter boards come down ahead of time, for where there's no reception
  useEffect(() => { if (days?.mamad) preloadMamad(days.mamad.map(b => b.date)); }, [days]);

  // ריבועוני only for a logged-in player, and only on a day that has one
  const miniId = auth?.info.user ? days?.mini ?? null : null;
  // in a room, its board is the one on screen until they leave
  const room = useRoom();
  const { shared } = room;
  // so the way back to the day's board works with no reception too
  const daily = days?.days.at(-1)?.date, inRoom = shared !== null;
  useEffect(() => { if (inRoom && daily) loadBoard(daily).catch(() => {}); }, [inRoom, daily]);
  const { game: loaded, error } = useGame(shared ? shared.board : mode === "mini" && miniId ? miniId : date, shared);
  // while the next day's board loads, the last one stays up, so Play isn't
  // remounted on a day change (what's open in it, and the login's notice, stay put)
  const lastGame = useRef<Game | null>(null);
  if (loaded) lastGame.current = loaded;
  const game = loaded ?? lastGame.current;
  // a first-time player learns on a practice board before the game opens
  const [learned, setLearned] = useState(() => hasSeen("tutorial"));
  // a player who starts after login came out isn't told it's new
  const finishTutorial = () => { markSeen("tutorial"); markSeen("login-news"); markSeen("mini-news"); markSeen("report"); setLearned(true); };

  if (!learned) return <div className="app"><Tutorial onDone={finishTutorial} /></div>;
  if (loadError || error) return <div className="app"><p className="status">לא הצלחנו לטעון את המשחק. נסו לרענן.</p></div>;
  if (!days || !game || !auth || room.resuming) return <div className="app"><div className="status"><Loader size="lg" /></div></div>;
  const updateUser = (patch: Partial<User>) => setAuth(a => a && a.info.user
    ? { ...a, info: { ...a.info, user: { ...a.info.user, ...patch } } } : a);
  return <Play days={days} refreshDays={refreshDays} game={game} setDate={setDate} auth={auth}
    updateUser={updateUser} setMode={setMode} room={room} />;
}

/** Days with anything found, on either board: a day played on both counts once. */
function savedDays(): number {
  const all = progressStore.all();
  return new Set(Object.keys(all).filter(id => all[id].found.length).map(boardDate)).size;
}

/** Play has mounted once this page load: only then is a solved board a refresh after the win */
let playMounted = false;

function Play({ days, refreshDays, game, setDate, auth, updateUser, setMode, room: control }:
  { days: DaysResponse; refreshDays: () => void; game: Game; setDate: (d: string) => void; auth: AuthState;
    updateUser: (patch: Partial<User>) => void; setMode: (m: Mode) => void; room: RoomControl }) {
  const { board, layout, found } = game;
  // the room, while a board of it is the one showing: until the next board comes (or the
  // day's, for whoever left), the room as it was on this one
  const here = control.room?.board === board.date ? control.room : null;
  const lastRoom = useRef(here);
  if (here) lastRoom.current = here;
  const room = here ?? (isTogether(board.date) ? lastRoom.current : null);
  // they left the room card to log in, and are back: it opens again, where they left it
  // (in the room already, the game itself is where they left)
  const [back, setBack] = useState(() => {
    const left = days.rooms && auth.info.user && auth.notice ? backFromLogin() : null;
    return left && control.room?.code === left.code ? null : left;
  });
  const loggedIn = auth.info.user !== null;
  useEffect(() => { if (loggedIn) forgetLogin(); }, [loggedIn]);
  const [invite, setInvite] = useState(invited ?? back?.code ?? null);
  const [roomOpen, setRoomOpen] = useState(!!days.rooms && (invite !== null ? control.room?.code !== invite : back !== null));
  const [tableOpen, setTableOpen] = useState(false);
  // in a room already, it's back to its board
  const openRoom = days.rooms ? () => {
    setMamadOpen(false);
    setWelcomeOpen(false);
    if (control.seated) control.stepIn();
    else setRoomOpen(true);
  } : undefined;
  // ריבועוני: today's only, so no archive and no way back to today
  const mini = isMini(board.date);
  const mamad = isMamad(board.date);
  const shelter = days.mamad ?? [];
  const [mamadOpen, setMamadOpen] = useState(false);
  const pickMamad = (id: string) => { setMamadOpen(false); setMode("daily"); setDate(id); };
  const [wordsOpen, setWordsOpen] = useState(false);
  // one sort for both word lists: the side panel and the modal are both mounted
  const { az, toggleSort } = useWordSort();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [leadersOpen, setLeadersOpen] = useState(false);
  const [defWord, setDefWord] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  // words they reported that we thank them for: a card, once
  const [thanks, setThanks] = useState(auth.info.user?.thanks ?? []);
  const closeThanks = () => { api.auth.thanksSeen(thanks).catch(() => {}); setThanks([]); };
  // back from a login (or a failed one), the account card says how it went
  const [notice, setNotice] = useState(auth.notice);
  const [accountOpen, setAccountOpen] = useState(auth.notice !== null && !back);
  const { providers, user } = auth.info;
  const loginOn = providers.google || providers.email || user !== null;
  // ריבועוני is new: its card opens by itself once, at the first load after it
  // came out, unless a login card is up (or the player is already on it).
  // Logged out, its switch opens the same card instead of the board.
  const [miniCardOpen, setMiniCardOpen] = useState(() =>
    loginOn && !!days.mini && !mini && auth.notice === null && !hasSeen("mini-news"));
  // the shelter boards' word to everyone comes before any other card, once; only
  // a login that just came back goes first (then it waits for the next load)
  // (shared boards came after it: whoever saw it before them gets it once more)
  const welcomeName = days.rooms ? "mamad-rooms" : "mamad-welcome";
  const [welcomeOpen, setWelcomeOpen] = useState(() =>
    shelter.length > 0 && auth.notice === null && !roomOpen && !control.room && !hasSeen(welcomeName));
  useEffect(() => { if (welcomeOpen) { markSeen("mamad-welcome"); markSeen(welcomeName); } }, [welcomeOpen, welcomeName]);
  const miniCardShown = miniCardOpen && !welcomeOpen && !mamadOpen && !roomOpen && !room;
  // seen once it shows, closed or not: a reload doesn't bring it back
  useEffect(() => { if (miniCardShown) markSeen("mini-news"); }, [miniCardShown]);
  const miniSwitch = loginOn && days.mini && !room ? {
    on: mini,
    locked: user === null,
    onSwitch: () => {
      if (mini) setMode("daily");
      else if (user) setMode("mini");
      else setMiniCardOpen(true);
    },
  } : undefined;
  // login is new: tell a logged-out player once, until they close the note or open the sheet
  const [newsSeen, setNewsSeen] = useState(() => hasSeen("login-news"));
  const seeNews = () => { markSeen("login-news"); setNewsSeen(true); };
  const openAccount = () => { setNotice(null); setAccountOpen(true); seeNews(); };
  // from the room card: closing the login without one goes back to it
  const [roomWaits, setRoomWaits] = useState(false);
  const loginForRoom = () => {
    leaveForLogin(invite ?? control.room?.code ?? null);
    setRoomOpen(false);
    setRoomWaits(true);
    openAccount();
  };
  const closeAccount = () => { setAccountOpen(false); if (roomWaits) { setRoomWaits(false); setRoomOpen(true); } };
  // the leaderboard is new: a note once, and a dot on its button until it's opened
  const [leadersSeen, setLeadersSeen] = useState(() => hasSeen("leaders"));
  // "today" is checked again, so the ranking is never yesterday's
  const openLeaders = () => { markSeen("leaders"); setLeadersSeen(true); setLeadersOpen(true); refreshDays(); };

  // on a computer the list is always beside the board, so the count opens nothing
  const wide = useMedia(WIDE_QUERY);
  const narrow = useMedia(NARROW_QUERY);

  const tileRefs = useRef<(HTMLDivElement | null)[]>([]);
  const { phase, turns, spin } = useSpin(game.rotate);
  const { path, handlers } = useSwipe(layout, tileRefs, game.submit, phase !== "idle");

  const swiping = withFinal(path.map(i => layout.letters[i]).join(""));
  // the others' finds, as they happen
  const theirs = useTheirFinds(here ? control.shared : null);
  const isToday = mini || board.date === days.today;
  // a shelter board: the way back is in the strip above, where they were picked
  const daily = days.days.at(-1)?.date;
  const backToDaily = mamad && daily ? () => { setMamadOpen(false); setDate(daily); } : undefined;
  const leaveRoomBoard = room && daily ? () => { setMode("daily"); setDate(daily); control.stepOut(); } : undefined;
  const showToday = !mini && !mamad && !room && !isToday && days.days.some(d => d.date === days.today);
  // one note at a time: the leaderboard's first, the login's after it
  const showLeadersNews = loginOn && !leadersSeen && isToday && !mini;
  const showNews = !newsSeen && user === null && isToday && !mini && !showLeadersNews;
  const mainFound = found.filter(f => f.cat === "main").length;
  const bonusFound = found.length - mainFound;
  const fraction = letterFraction(found, board.mainLetters);

  // Hanukkah: the day's candle, and which of the eight boards are solved (שמונה נרות)
  const hanukkahDay = !mini && board.skin?.name === HANUKKAH ? board.skin.day ?? null : null;
  const solvedNights = useMemo(
    () => (hanukkahDay ? hanukkahSolved(days.days, progressStore.all(), board.date) : []),
    // `found`: this board's finds are saved before the render that has them
    [hanukkahDay, days.days, board.date, found]); // eslint-disable-line react-hooks/exhaustive-deps

  // share opens a sheet with the result as a picture (and as text)
  const [shareOpen, setShareOpen] = useState(false);
  const shareProgress = () => setShareOpen(true);
  // built only while the sheet is open: Play renders on every move of a swipe
  const gameName = mini ? "ריבועוני" : mamad ? "ריבועון לממ״ד" : room ? "ריבועון, לוח משותף" : "ריבועון";
  const shareData = useMemo(() => {
    if (!shareOpen) return null;
    const day = boardDate(board.date);
    const result = { main: mainFound, bonus: bonusFound, mainTotal: board.mainTotal, layout, found,
      groups: board.groups, game: gameName, number: mini || room ? null : board.number,
      hanukkah: hanukkahDay ? { day: hanukkahDay, solved: solvedNights.length } : null };
    return {
      text: shareText(result),
      card: { ...result, when: mamad || room ? MAMAD_SLOGAN : `${weekday(day)} ${shortDate(day)}`.trim(), host: window.location.host },
    };
  }, [shareOpen, mainFound, bonusFound, board, layout, found, gameName, mini, mamad, room, hanukkahDay, solvedNights]);
  const hintsOpen = useMemo(() => openHints(fraction), [fraction]);
  const crowd = useDayStats(room ? null : board.date);
  useSkin(board.skin);

  // The last main word, found just now: a wave across the board, then the
  // finish card. Today's board already solved when the page loads (a refresh
  // after the win) gets them too, once; coming back to it from another day doesn't.
  const finder = room ? control.shared?.finder : undefined;
  const finderRef = useRef(finder);
  finderRef.current = finder;
  const [won, setWon] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const solved = useRef({ date: board.date, n: mainFound });
  const [reloadWin] = useState(() => !playMounted && isToday && mainFound >= board.mainTotal ? board.date : null);
  const reloadShown = useRef(false);
  useEffect(() => { playMounted = true; }, []);
  // another board came (someone in the room moved on): the last one's card and words go
  useEffect(() => { setFinishOpen(false); setWordsOpen(false); setTableOpen(false); }, [board.date]);
  useEffect(() => {
    const was = solved.current;
    solved.current = { date: board.date, n: mainFound };
    // off to another day, even before the card showed: coming back doesn't replay it
    if (board.date !== reloadWin) reloadShown.current = true;
    const justWon = was.date === board.date && was.n < board.mainTotal && mainFound >= board.mainTotal;
    const reload = reloadWin === board.date && !reloadShown.current;
    if (!justWon && !reload) return;
    // the last word was someone else's: it's shown first
    const last = found.findLast(f => f.cat === "main");
    const wait = last && finderRef.current?.(last.by) ? 1500 : 0;
    const wave = setTimeout(() => setWon(true), wait);
    // marked when the card shows, not before: a strict-mode rerun must still get it
    const card = setTimeout(() => { reloadShown.current = true; setFinishOpen(true); }, wait + 900);
    const calm = setTimeout(() => setWon(false), wait + 2200);
    // leaving the board mid-wave (another day) mustn't leave the next board's tiles waving
    return () => { clearTimeout(wave); clearTimeout(card); clearTimeout(calm); setWon(false); };
  }, [mainFound, board.date, board.mainTotal, reloadWin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each hint, and the first bonus and theme word, is explained once, the first
  // time this player ever meets it. One card at a time, in the order they came.
  const [intros, setIntros] = useState<Intro[]>([]);
  const queue = useCallback((add: Intro[]) => setIntros(q => [
    ...q,
    ...add.filter(i => !hasSeen(introName(i)) && !q.some(o => introName(o) === introName(i))),
  ]), []);
  // a new day drops the cards still waiting (their words and theme belong to the
  // old board); the hints open on the new one queue again just below
  useEffect(() => setIntros([]), [board.date]);
  useEffect(() => {
    queue(HINTS.filter(h => hintsOpen.has(h.id)).map(h => ({ kind: "hint", hint: h.id })));
  }, [hintsOpen, board.date, queue]);
  // reporting words is new: a card about it, once
  useEffect(() => queue([{ kind: "report" }]), [board.date, queue]);
  const { fresh } = game;
  useEffect(() => {
    const f = fresh ? found.find(x => x.w === fresh) : undefined;
    if (f?.cat === "bonus") queue([{ kind: "bonus", word: f.w }]);
    else if (f?.theme) queue([{ kind: "theme", word: f.w, theme: board.theme }]);
  }, [fresh, found, board.theme, queue]);
  // mark and drop in one step, so a double tap can't drop the next card unseen
  const closeIntro = () => setIntros(q => {
    if (q[0]) markSeen(introName(q[0]));
    return q.slice(1);
  });

  // Hanukkah's free word: once given, the list closes so its path lights on the board
  const { claimGift } = game;
  const gift = useMemo((): GiftOffer | undefined => (board.gift
    ? { word: found.find(f => f.gift)?.w ?? null, claim: slot => claimGift(slot).then(() => setWordsOpen(false)) }
    : undefined), [board.gift, found, claimGift]);
  const thanksShown = thanks.length > 0 && !accountOpen && !finishOpen && !miniCardOpen && !welcomeOpen && !roomOpen && !tableOpen;
  const foundBy = (w: string) => {
    const f = room && found.find(x => x.w === w);
    return f ? finder?.(f.by)?.name ?? (f.by === room.me ? "אתם" : null) : null;
  };
  const dreidel = board.skin?.name === "hanukkah";

  const pickDay = (d: string) => { setArchiveOpen(false); if (d !== board.date) setDate(d); };
  const showOnBoard = useCallback((w: string) => {
    setDefWord(null);
    setWordsOpen(false);
    game.showWord(w);
  }, [game]);

  return (
    <div className={["app", wide && "wide", mini && "mini"].filter(Boolean).join(" ")}>
      <section className="play" aria-label="הלוח">
        <Masthead day={board} isToday={isToday} skin={board.skin}
          onHelp={() => setHelpOpen(true)}
          account={loginOn ? { user, onOpen: openAccount } : undefined} mini={miniSwitch} round={room?.round} />
        {room ? <RoomStrip room={room} offline={control.offline} solved={mainFound >= board.mainTotal} onOpen={() => setRoomOpen(true)} />
          : <MamadStrip onOpen={shelter.length > 0 ? () => setMamadOpen(true) : undefined} onDaily={backToDaily}
              room={openRoom && { seated: control.seated, onClick: openRoom }} />}
        {loginOn && showNews && (
          <News to="acct" onOpen={openAccount} onDismiss={seeNews}>
            התחברו כדי שההתקדמות שלכם תישמר, ותוכלו להמשיך אותה מכל המכשירים שלכם.
          </News>
        )}

        <Score found={mainFound} total={board.mainTotal} bonus={bonusFound}
          rank={rankFor(fraction)} fraction={fraction} crowd={crowd} isToday={isToday} label={room ? "מצאתם ביחד" : undefined}
          onOpen={wide ? undefined : () => setWordsOpen(true)} />

        <div className="boardwrap" style={boardVars(layout)}>
          <Readout current={swiping || game.pending || ""} waiting={!swiping && !!game.pending}
            toast={game.toast} onWord={setDefWord} onReport={() => {
              const r = game.toast?.report;
              if (r) setReporting({ kind: "missing", date: board.date, ...r });
            }} />
          <Board layout={layout} path={path} live={game.live} hints={game.hints} flash={game.flash} spin={phase} won={won} theirs={theirs}
            tileRefs={tileRefs} handlers={handlers} />
        </div>

        <div className="tools">
          {showLeadersNews && (
            <News to="leaders" onOpen={openLeaders} onDismiss={() => { markSeen("leaders"); setLeadersSeen(true); }}>
              טבלת המובילים: מי מצא הכי הרבה מילים היום, ומי שומר על רצף הכי ארוך. הוסיפו את השם שלכם והצטרפו.
            </News>
          )}
          <SpinButton turns={turns} onClick={spin} dreidel={dreidel} />
          <span className="toolsend">
            {found.length > 0 && <SharePill round={(showToday || !!room) && narrow} onClick={shareProgress} />}
            {leaveRoomBoard && <DailyPill onClick={leaveRoomBoard} />}
            {showToday && <TodayPill onClick={() => setDate(days.today)} />}
            {!mini && !room && <ArchivePill round={showToday && narrow} onClick={() => setArchiveOpen(true)} />}
            {/* in a room, the table is the room's own */}
            {room ? <LeadersPill label="טבלת המשחק" onClick={() => setTableOpen(true)} />
              : loginOn && <LeadersPill fresh={!leadersSeen} onClick={openLeaders} />}
          </span>
        </div>
      </section>

      <WordsPanel className="side" board={board} found={found} fresh={game.fresh}
        reveals={game.reveals} hintsOpen={hintsOpen} az={az} onToggleSort={toggleSort}
        onWord={setDefWord} gift={gift} finder={finder} />
      <WordsModal open={wordsOpen && !wide} onClose={() => setWordsOpen(false)} board={board}
        found={found} fresh={game.fresh} reveals={game.reveals} hintsOpen={hintsOpen}
        az={az} onToggleSort={toggleSort} onWord={setDefWord} gift={gift} finder={finder} />
      <ArchiveModal open={archiveOpen} onClose={() => setArchiveOpen(false)} days={days.days}
        today={days.today} current={board.date}
        progress={archiveOpen ? progressStore.all() : {}} onPick={pickDay} />
      <MamadWelcome open={welcomeOpen} onClose={() => setWelcomeOpen(false)}
        onBoards={() => { setWelcomeOpen(false); setMamadOpen(true); }} onRoom={openRoom} />
      <MamadModal open={mamadOpen} onClose={() => setMamadOpen(false)} boards={shelter} current={board.date}
        progress={mamadOpen ? progressStore.all() : {}} onPick={pickMamad} onDaily={backToDaily} onRoom={openRoom} />
      <RoomModal open={roomOpen} onClose={() => { setRoomOpen(false); setInvite(null); setBack(null); }} control={control} invite={invite}
        loggedIn={loggedIn} onLogin={loginOn ? loginForRoom : undefined} back={back !== null}
        total={board.mainTotal} onWord={setDefWord} solved={!!here && mainFound >= board.mainTotal} onCreated={() => setInvite(null)}
        name={user ? user.nickname || user.name : ""} />
      <RoomTable room={room} total={board.mainTotal} open={tableOpen} onClose={() => setTableOpen(false)} onWord={setDefWord} />
      <DefinitionModal word={defWord} onClose={() => setDefWord(null)} onShow={showOnBoard}
        foundBy={foundBy} onReport={w => setReporting({ kind: "odd", date: board.date, word: w })} />
      <ReportModal target={reporting} onClose={() => setReporting(null)}
        loggedIn={loginOn ? user !== null : undefined} />
      <AwardModal shown={thanksShown ? { award: "words", thanks } : null} onClose={closeThanks} />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <MiniModal open={miniCardShown} onClose={() => setMiniCardOpen(false)} loggedIn={user !== null}
        onPlay={() => { setMiniCardOpen(false); setMode("mini"); }}
        onLogin={() => { setMiniCardOpen(false); setMode("mini"); openAccount(); }} />
      <FinishModal open={finishOpen && !welcomeOpen && !roomOpen && !tableOpen} onClose={() => setFinishOpen(false)} board={board} bonus={bonusFound}
        onShare={shareProgress} hanukkah={hanukkahDay ? solvedNights : undefined}
        onMamad={mamad && shelter.length > 0 ? () => { setFinishOpen(false); setMamadOpen(true); } : undefined}
        room={room ? { players: <RoomPlayers room={room} total={board.mainTotal} />, onNext: () => { control.next(room.round).catch(() => setRoomOpen(true)); } } : undefined}
        isToday={isToday} user={user} onAccount={() => { setFinishOpen(false); openAccount(); }}
        onLeaders={loginOn ? () => { setFinishOpen(false); openLeaders(); } : undefined} mini={mini} />
      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} data={shareData} />
      <LeaderboardModal open={leadersOpen} onClose={() => setLeadersOpen(false)} date={days.today} user={user}
        mini={user ? days.mini : null} startMini={mini}
        onAccount={openAccount} />
      <AccountModal open={accountOpen} onClose={closeAccount} auth={auth.info} notice={notice}
        savedDays={accountOpen ? savedDays() : 0}
        onUser={updateUser} />
      <IntroModal intro={welcomeOpen || mamadOpen || roomOpen || tableOpen || helpOpen || accountOpen || leadersOpen || finishOpen || miniCardOpen || thanksShown ? null : intros[0] ?? null} onClose={closeIntro} />
    </div>
  );
}
