import type { ReactNode } from "react";

export function NotaLink(){return <a className="terminal-link" href="https://deeplink.endhonesa.com/" title="List of our deep links." target="_blank" rel="noreferrer">Prof. NOTA</a>;}
export function NotaSignature(){return <>{"\u00a0"}Regards,<br/>{"\u00a0"}<NotaLink/></>;}
export default function NotaMessage({title,children}:{title:string;children:ReactNode}){
 return <div data-testid="nota-terminal-message" className="min-w-0 break-words">
  <span className="terminal-title">==== {title} =======</span><br/><br/>
  <span data-testid="nota-message-greeting">{"\u00a0"}Hi, we are <NotaLink/>!</span><br/><br/>
  {children}<br/><br/>
  <span data-testid="nota-message-signature"><NotaSignature/></span><br/><br/><br/>
  <span className="terminal-title">==== 47 =======</span><br/><br/>
 </div>;
}
