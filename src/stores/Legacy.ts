import { RomContext } from "../classes/RomContext.js";

/** The one ROM used by the old static API (WPCEdit.setRom, fullFrameImage, …). */
export const legacy = { ctx: new RomContext() };
