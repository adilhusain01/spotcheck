// Where the Spotcheck server lives. Pages on localhost talk to the local server.
window.SPOTCHECK_API = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? location.origin
  : "https://spotcheck-api.adilhusain.dev";
