import { useKeyboardInput } from "../../hooks/useKeyboardInput";
import { useEffect, useRef, useState } from "react";
import Prompt from "./Prompt";
import TerminalTitle from "./TerminalTitle";
import { useScrollToBottom } from "../../hooks/useScrollToBottom";
import PromptSession from "../../classes/prompt-session";
import ResultDiv from "./ResultDiv";
import { motdText } from "../../const/commands";
import { useIsMobile } from "../../hooks/useIsMobile";
import { isTransparencyCommand, type PolicyCommand } from "../../const/policy-commands";
import TransparencyResult from "./TransparencyResult";

const TerminalContainer = ({ active = true, initialPolicyCommand }: { active?: boolean; initialPolicyCommand?: PolicyCommand } = {}) => {
  const isMobile = useIsMobile();

  const [isMotdVisible, setIsMotdVisible] = useState<boolean>(!initialPolicyCommand);
  const [terminalClasses, setTerminalClasses] = useState<string>(
    "scale-100 opacity-100"
  );
  const bottomRef = useRef<HTMLDivElement>(null);
  const initialRead = useRef(!!initialPolicyCommand);
  useScrollToBottom(initialRead.current ? null : bottomRef.current);

  const [prompts, setPrompts] = useState<PromptSession[]>(() => {
    if(!initialPolicyCommand)return [new PromptSession()];
    const initial=new PromptSession();
    initial.handleEnterClick(initialPolicyCommand);
    return [initial,new PromptSession()];
  });

  const handleEnterPress = () => {
    initialRead.current=false;
    if (promptText.trim().toLowerCase().split(" ")[0] === "!clear!") {
      setPrompts([new PromptSession()]);
      setIsMotdVisible(false);
      return;
    }

    setPrompts((prev) => {
      prev[prev.length - 1].handleEnterClick(promptText);
      return [...prev, new PromptSession()];
    });
  };

  const promptText = useKeyboardInput(handleEnterPress, () => {
    initialRead.current=false;
    setPrompts([new PromptSession()]);
    setIsMotdVisible(false);
  }, active);

  useEffect(() => {
    if(!initialRead.current)bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [prompts, promptText]);

  return (
    <section
      className={`rounded-md w-full h-full bg-nota-gray-dark/[.96] 
        border border-solid border-nota-border font-nota 
        text-sm shadow-terminal flex flex-col overflow-hidden 
        cursor-default resize ${terminalClasses} transition-all duration-100`}
    >
      <TerminalTitle
        closeTerminal={() => setTerminalClasses("scale-0 opacity-0")}
      />

      <div
        className="px-1 text-nota-blue text-sm w-full h-full
          overflow-y-auto terminal-scrollbar pb-2 pt-1"
      >
        {isMobile && !initialPolicyCommand && (
          <ResultDiv
            text={`<span class="terminal-title">==== Error 47 Error =======</span><br />
            <br />
            <span class="terminal-error" title="Please read the hint below for more information.">Error: There is no physical keyboard on your device.</span><br />
            <br />
            Hint: Since this <a class="terminal-link" href="#" title="Open another NOTA's console on new tab." target="_blank" rel="noreferrer">NOTA's console</a> can't work on devices without a physical keyboard, please change your device and revisit this <a class="terminal-link" href="#" title="Open another NOTA's console on new tab." target="_blank" rel="noreferrer">NOTA's console</a>.<br />
            <br /><br />
            <span class="terminal-title">==== Error 47 Error =======</span><br />
            <br />`}
          />
        )}
        {isMotdVisible && <ResultDiv text={motdText()} />}

        {prompts.map((prompt, index) => {
          return (
            <div key={`prompt-${index}`}>
              <Prompt
                text={prompt.enterPressed ? prompt.promptText : promptText}
                showCursor={prompt.showCursor}
              />

              {prompt.result !== undefined && (
                isTransparencyCommand(prompt.promptText) ? <TransparencyResult /> : <ResultDiv text={prompt.result} />
              )}
            </div>
          );
        })}

        <div ref={bottomRef} />
      </div>
    </section>
  );
};

export default TerminalContainer;
