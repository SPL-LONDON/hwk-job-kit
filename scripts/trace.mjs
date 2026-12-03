// Find which licence a leaked copy of the instructions came from.
// Usage: node scripts/trace.mjs leaked.txt
// Prints the buyer code. Match it in Netlify Blobs (store "kit-customers"):
// the record whose key starts with lic/<code> is the buyer.
import { readFileSync } from "node:fs";
const text = readFileSync(process.argv[2], "utf8");
const m = text.match(/⁠([​‌]{32})⁠/);
if (!m) { console.log("No buyer code found. The copy may have been retyped or cleaned."); process.exit(1); }
const bits = [...m[1]].map((c) => (c === "​" ? "0" : "1")).join("");
console.log("Buyer code:", parseInt(bits, 2).toString(16).padStart(8, "0"));
