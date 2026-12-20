// One overwrite per attempt in the existing local queue. Never copy a URL,
// request, response or message. This object is not part of either wire body.
export function attemptInfo(at,via,tries,end,http,error) {
  const info={at,via,tries};
  if (end!=null && end>=at && end-at<=600000) info.ms=Math.round(end-at);
  if (Number.isInteger(http) && http>=100 && http<=599) info.http=http;
  if (error) info.failure=error?.name==="TimeoutError"?"timeout":
    error?.name==="SyntaxError"?"parse":http?"incomplete":"transport";
  return info;
}
