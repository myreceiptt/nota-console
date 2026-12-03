import { notaReply, showNotaSignature } from "../../const/nota-reply";

type Props = { answer:string; state:"pending"|"complete"|"incomplete"; finish?:string };
function NotaLink(){return <a className="terminal-link" href="https://deeplink.endhonesa.com/" title="List of our deep links." target="_blank" rel="noreferrer">Prof. NOTA</a>;}
function Greeting({text}:{text:string}){
 const parts=text.split("Prof. NOTA");
 return <>{parts.map((part,i)=><span key={i}>{i>0&&<NotaLink/>}{part}</span>)}</>;
}
export default function NotaReply({answer,state,finish}:Props){
 const {greeting,body}=notaReply(answer,state==="pending");
 const signed=showNotaSignature(answer,state,finish);
 return <div className="whitespace-pre-wrap break-words" data-testid="notagent-answer">
  <br/>
  {greeting&&<><span data-testid="nota-reply-greeting">{"\u00a0"}<Greeting text={greeting}/></span>{body&&<><br/><br/></>}</>}
  {body&&<span data-testid="nota-reply-body">{body}</span>}
  {signed&&<><br/><br/><span data-testid="nota-reply-signature">{"\u00a0"}Regards,<br/>{"\u00a0"}<NotaLink/></span><br/><br/><br/></>}
 </div>;
}
