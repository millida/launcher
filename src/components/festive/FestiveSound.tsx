import { useEffect } from "react";
import { playBell, playCrunch } from "../../lib/festiveAudio";
import { MUSIC_SRC } from "../../lib/festiveMusic";
import { useFestiveMusic } from "../../lib/festiveStore";
import { setSoundHook, soundVolume, type SoundEvent } from "../../lib/sound";

/** Клики — хруст снега вместо нотного блока. */
const CRUNCH: ReadonlySet<SoundEvent> = new Set(["click", "nav", "toggle"]);
/** Награды и сундуки — колокольчик поверх звука игры. */
const BELL: ReadonlySet<SoundEvent> = new Set([
  "chest_open",
  "case_burst",
  "achievement",
  "success",
]);
const BIG_BELL: ReadonlySet<SoundEvent> = new Set(["chest_gold", "chest_epic"]);

/**
 * Звук новогодней темы. Музыка — не свой плеер: тема ставит <html data-season-track>, и state/music играет
 * трек вместо радио Millida в обычном плеере (пауза, громкость, «без звука», игра и трей — как у радио).
 * Звуки интерфейса — через подмену в lib/sound: режим и громкость звука общие.
 */
export function FestiveSound() {
  const on = useFestiveMusic((s) => s.on);

  useEffect(() => {
    setSoundHook((ev) => {
      const level = soundVolume() / 100;
      if (CRUNCH.has(ev)) {
        playCrunch(level);
        return true;
      }
      if (BIG_BELL.has(ev)) playBell(level, true);
      else if (BELL.has(ev)) playBell(level);
      return false;
    });
    return () => {
      setSoundHook(null);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (on) root.setAttribute("data-season-track", MUSIC_SRC);
    else root.removeAttribute("data-season-track");
    return () => root.removeAttribute("data-season-track");
  }, [on]);

  return null;
}
