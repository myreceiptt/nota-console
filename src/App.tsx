import Main from "./components/layout/Main";
import ModeShell from "./components/layout/ModeShell";
import PreviewPolicyPage from "./components/layout/PreviewPolicyPage";

const App = () => {
  const route=window.location.pathname.replace(/\/$/,"");
  if(import.meta.env.VITE_P51R_PREVIEW_UI==="true"&&(route==="/privacy"||route==="/terms"||route==="/transparency"))return <PreviewPolicyPage route={route}/>;
  return (
    <div
      className="w-screen h-screen overflow-hidden bg-nota bg-cover 
        bg-center bg-no-repeat flex items-center justify-center flex-col gap-6"
    >
      <Main>
        <ModeShell />
      </Main>
    </div>
  );
};

export default App;
