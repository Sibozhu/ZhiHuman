const PROJECT="zhihuman-516315";
const ROOT="projects/"+PROJECT+"/databases/(default)/documents";
function fire(path,body) {
  const request={method:body?"post":"get",muteHttpExceptions:true,followRedirects:false,
    headers:{Authorization:"Bearer "+ScriptApp.getOAuthToken(),"x-goog-user-project":PROJECT}};
  if(body) {
    request.contentType="application/json";
    request.payload=JSON.stringify(body);
  }
  const r=UrlFetchApp.fetch("https://firestore.googleapis.com/v1/"+ROOT+path,request);
  if(!body && r.getResponseCode()===404) return null;
  if(r.getResponseCode()!==200) throw Error("Firestore HTTP "+r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function put(path,fields,old) {
  return {update:{name:ROOT+"/"+path,fields},currentDocument:old?{updateTime:old.updateTime}:{exists:false}};
}
