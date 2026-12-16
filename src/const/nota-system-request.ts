export type SystemRequest = "Identity" | "Usage" | "Agreements" | "Receipts" | "Sign out";
export function systemRequest(value:string):SystemRequest|undefined {
 const q=value.trim().toLowerCase().replace(/[?!.]+$/,"").trim();
 const aliases:Record<SystemRequest,string[]>={
  Identity:["identity","!identity","who am i","show my identity","show me my identity","siapa saya","siapa aku"],
  Usage:["usage","!usage","show usage","show my usage","how many tokens have i used","berapa token yang sudah aku gunakan","penggunaan saya"],
  Agreements:["agreements","!agreements","what agreements have i accepted","show my agreements","persetujuan saya"],
  Receipts:["receipts","!receipts","show me my agreement receipts","show my receipts","riwayat persetujuan saya"],
  "Sign out":["sign out","!signout","i want to sign out","logout"]
 };
 return (Object.keys(aliases) as SystemRequest[]).find(k=>aliases[k].includes(q));
}
