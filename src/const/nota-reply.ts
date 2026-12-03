// Presentation only. Never modify the answer stored in conversation history.
const greetingLine = /^(?:(?:OiOi[!.]?(?:\s+(?:Hi|Hello|Halo|Hai)[!.,]?(?:\s+(?:we are|kami(?: adalah)?) Prof\. NOTA[!.]?)?)?)|(?:(?:Hi|Hello|Halo|Hai)[!.,]?(?:\s+(?:we are|kami(?: adalah)?) Prof\. NOTA[!.]?)?)|(?:(?:Good (?:morning|afternoon|evening)|Selamat (?:pagi|siang|sore|malam))[!.]?))$/i;
const headingLine = /^[\p{L}\p{N}][\p{L}\p{N} ,?'’():/&-]{0,77}\.\.\.$/u;

// Mirror WHOIS subheadings: two blank lines before, one after, one NBSP.
// Preserve code fences, code indentation, quoted text, and ordinary paragraphs.
function formatBody(body:string):string {
 const lines=body.split("\n"), result:string[]=[];
 let fence:string|null=null;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const marker=line.match(/^\s*(`{3,}|~{3,})/);
  if(marker){
   if(!fence)fence=marker[1][0];
   else if(marker[1][0]===fence)fence=null;
   result.push(line);continue;
  }
  if(!fence&&i>0&&i<lines.length-1&&lines[i-1]===""&&lines[i+1]===""&&headingLine.test(line)){
   while(result.at(-1)==="")result.pop();
   result.push("","","\u00a0"+line);
   while(i+1<lines.length&&lines[i+1]==="")i++;
   result.push("");
  }else result.push(line);
 }
 return result.join("\n");
}

export function notaReply(raw:string,pending:boolean):{greeting:string;body:string} {
 const value=raw.replace(/\r\n?/g,"\n").replace(/^\n+/,"");
 if(!value)return {greeting:"",body:pending?"…":""};
 const firstBreak=value.indexOf("\n");
 const first=(firstBreak<0?value:value.slice(0,firstBreak)).trim();
 if(greetingLine.test(first)){
  return {greeting:first,body:formatBody(firstBreak<0?"":value.slice(firstBreak+1).replace(/^\n+/,"").replace(/\n+$/,""))};
 }
 // A greeting may arrive across chunks; don't flash a duplicate fallback.
 if(pending&&firstBreak<0&&first.length<90&&/^(?:oioi|hi|hello|halo|hai|good |selamat )/i.test(first))return {greeting:"",body:value};
 // When the model omits a standalone greeting, keep its entire answer.
 return {greeting:"OiOi!",body:formatBody(value.replace(/\n+$/,""))};
}

export function showNotaSignature(raw:string,state:"pending"|"complete"|"incomplete",finish?:string):boolean {
 return state==="complete"&&finish==="stop"&&!!raw.trim();
}
