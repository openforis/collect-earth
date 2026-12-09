/** One observation; `cloud` is the scene's cloud cover in percent (Landsat and Sentinel-2 series only). */
export interface Point { date: number; value: number; cloud?: number; [k: string]: unknown }
