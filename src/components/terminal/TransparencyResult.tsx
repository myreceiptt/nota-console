import { useEffect, useState } from "react";
import ResultDiv from "./ResultDiv";
import { readTransparencyReceipt, transparencyText } from "../../const/policy-commands";
export default function TransparencyResult() {
  const [text,setText]=useState(()=>transparencyText());
  useEffect(()=>{
    const controller=new AbortController();
    void fetch("/api/ai/pilot-transparency",{cache:"no-store",signal:controller.signal})
      .then(async response=>{
        const receipt=readTransparencyReceipt(await response.json());
        if(!response.ok||!receipt)throw Error("unavailable");
        if(!controller.signal.aborted)setText(transparencyText("available",receipt));
      }).catch(()=>{if(!controller.signal.aborted)setText(transparencyText("unavailable"));});
    return ()=>controller.abort();
  },[]);
  return <ResultDiv text={text}/>;
}
