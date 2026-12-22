export const THEME_KEY = "crowd.theme";

/** Runs before the first paint, so the page never flashes in the wrong colours. */
export const THEME_SCRIPT = `(()=>{let t="auto";try{t=localStorage.getItem("${THEME_KEY}")||t}catch{}document.documentElement.dataset.theme=t==="dark"||(t==="auto"&&matchMedia("(prefers-color-scheme: dark)").matches)?"dark":"light"})()`;
