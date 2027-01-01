// Writes Kitbash's picture file from app/site/promos/build-bot-art.ts: node --experimental-strip-types scripts/site/build-bot-art.mts
import { writeFileSync } from "node:fs";
import { kitbashFile } from "../../app/site/promos/build-bot-art.ts";
writeFileSync("public/site/img/build-bot/kitbash.svg", kitbashFile() + "\n");
