// Where the Spotcheck server lives. Local pages read the live server so cameras show as they really are;
// add ?api=local to talk to a server running on this machine.
window.SPOTCHECK_API = new URLSearchParams(location.search).get("api") === "local"
  ? location.origin
  : "https://spotcheck-api.adilhusain.dev";
