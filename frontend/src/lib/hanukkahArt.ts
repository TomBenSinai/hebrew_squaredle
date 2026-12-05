import { hanukkiahSvg } from "./hanukkiah";

export { candleName, NIGHTS } from "./hanukkah";

/** The day's hanukkiah for the share picture, in its night colours. */
export const hanukkiahSvgFor = (day: number) =>
  hanukkiahSvg(day, { metal: "#F5EEDA", candle: "#8FA3D9", flame: "#F3BE52" });
