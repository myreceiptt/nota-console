// Only bounded, explicit read intents are intercepted. No AI or arbitrary tool invocation.
export type AccountAction = "Identity"|"Usage"|"Agreements"|"Receipts"|"Sign out";
const aliases:Record<AccountAction,string[]> = {
 Identity:["identity","who am i","show my identity","show my account","my account","siapa saya","siapa aku","identitas saya","identitas aku"],
 Usage:["usage","show my usage","how many tokens have i used","how many tokens have i used today","show my token usage","my usage","penggunaan token saya","berapa token yang sudah saya gunakan","berapa token yang sudah aku gunakan","sisa permintaan hari ini"],
 Agreements:["agreements","show my agreements","what agreements have i accepted","show my ai consent","my consent","persetujuan saya","tampilkan persetujuan saya"],
 Receipts:["receipts","show me my agreement receipts","show my receipts","my agreement receipts","tampilkan receipt saya","riwayat persetujuan saya"],
 "Sign out":["sign out","log out","logout","i want to sign out","i want to log out","keluar akun","saya ingin keluar","aku ingin keluar"]
};
export function accountAction(text:string):AccountAction|undefined{
 const normalized=text.trim().toLowerCase().replace(/[?!.,]+$/g,"").replace(/\s+/g," ").trim();
 return (Object.keys(aliases) as AccountAction[]).find(k=>aliases[k].includes(normalized));
}
