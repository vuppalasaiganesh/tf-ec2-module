'use strict';
const TELUGU = {
  'New tab': 'కొత్త ట్యాబ్', 'New window': 'కొత్త విండో', 'New private window': 'కొత్త ప్రైవేట్ విండో', 'Reopen closed tab': 'మూసిన ట్యాబ్ తెరువు', 'Close tab': 'ట్యాబ్ మూసివేయి',
  Settings: 'సెట్టింగ్‌లు', History: 'చరిత్ర', Bookmarks: 'బుక్‌మార్క్‌లు', Downloads: 'డౌన్‌లోడ్‌లు', File: 'ఫైల్', View: 'వీక్షణ', Tabs: 'ట్యాబ్‌లు',
  Back: 'వెనుకకు', Forward: 'ముందుకు', Reload: 'రీలోడ్', 'Reload without cache': 'కాష్ లేకుండా రీలోడ్', Stop: 'ఆపు', 'Address bar': 'చిరునామా పట్టీ', 'Command palette': 'ఆదేశాల జాబితా',
  'Find in page': 'పేజీలో వెతుకు', 'Zoom in': 'పెద్దది చేయి', 'Zoom out': 'చిన్నది చేయి', 'Actual size': 'అసలు పరిమాణం', Reader: 'రీడర్', 'Split view': 'రెండు పేజీలు పక్కపక్కన', 'Picture in picture': 'తేలే వీడియో',
  Assistant: 'సహాయకుడు', Inspect: 'పరిశీలించు', Print: 'ముద్రించు', 'Save as PDF': 'PDFగా సేవ్ చేయి', Screenshot: 'స్క్రీన్‌షాట్', 'Bookmark this page': 'ఈ పేజీని బుక్‌మార్క్ చేయి',
  'Next tab': 'తదుపరి ట్యాబ్', 'Previous tab': 'మునుపటి ట్యాబ్', 'Pin or unpin': 'పిన్ / అన్‌పిన్', 'Mute or unmute': 'మ్యూట్ / అన్‌మ్యూట్', 'Sleep other tabs': 'ఇతర ట్యాబ్‌లను నిద్రపుచ్చు', 'Duplicate tab': 'ట్యాబ్ నకలు',
  'Open link in new tab': 'లింక్‌ను కొత్త ట్యాబ్‌లో తెరువు', 'Open link in split view': 'లింక్‌ను పక్కన తెరువు', 'Open link in private window': 'లింక్‌ను ప్రైవేట్ విండోలో తెరువు', 'Copy link': 'లింక్ కాపీ చేయి',
  'Save image': 'చిత్రాన్ని సేవ్ చేయి', 'Copy image': 'చిత్రాన్ని కాపీ చేయి', 'Search the web for selection': 'ఎంచుకున్నది వెబ్‌లో వెతుకు', 'Explain with assistant': 'సహాయకుడితో వివరించు', 'Translate to Telugu': 'తెలుగులోకి అనువదించు',
  'Remember in Vidya': 'విద్యలో గుర్తుంచుకో', 'Summarize page': 'పేజీ సారాంశం',
  'Search or enter address': 'వెతకండి లేదా చిరునామా టైప్ చేయండి', 'Search tabs, pages and commands': 'ట్యాబ్‌లు, పేజీలు, ఆదేశాలు వెతకండి', Summarize: 'సారాంశం', 'Key points': 'ముఖ్యాంశాలు', 'In Telugu': 'తెలుగులో', 'Look at page': 'పేజీని చూడు', 'Save to Vidya': 'విద్యలో సేవ్ చేయి',
  'Ask about this page': 'ఈ పేజీ గురించి అడగండి', 'Ask anything': 'ఏదైనా అడగండి', Send: 'పంపు', 'New chat': 'కొత్త సంభాషణ', 'Include this page': 'ఈ పేజీని జతచేయి', 'All tabs here': 'ఇక్కడి అన్ని ట్యాబ్‌లు', 'Act on pages': 'పేజీలపై పని చేయి', 'Read aloud': 'చదివి వినిపించు', Copy: 'కాపీ', 'Open full page': 'పూర్తి పేజీ తెరువు',
  'Hold to speak': 'మాట్లాడటానికి నొక్కి పట్టుకోండి', 'Allow once': 'ఈసారి అనుమతించు', 'Always allow': 'ఎప్పుడూ అనుమతించు', Block: 'నిరోధించు', "Don't allow": 'అనుమతించవద్దు', Allow: 'అనుమతించు', 'Allow on this site for this task': 'ఈ పనికి ఈ సైట్‌లో అనుమతించు', Cancel: 'రద్దు చేయి',
  Protected: 'రక్షణ ఉంది', 'Shields down': 'రక్షణ లేదు', 'Private window': 'ప్రైవేట్ విండో', General: 'సాధారణం', Privacy: 'గోప్యత', 'Assistants': 'సహాయకులు', Language: 'భాష', 'Search engine': 'శోధన ఇంజిన్', Theme: 'థీమ్', 'Tab layout': 'ట్యాబ్‌ల అమరిక', Connected: 'కనెక్ట్ అయింది', 'Not connected': 'కనెక్ట్ కాలేదు',
  'New space': 'కొత్త స్పేస్', Create: 'సృష్టించు', 'Clear data': 'డేటా తొలగించు', 'Search history': 'చరిత్రలో వెతుకు', 'Search bookmarks': 'బుక్‌మార్క్‌లలో వెతుకు', 'Nothing here yet.': 'ఇక్కడ ఇంకా ఏమీ లేదు.', 'Try again': 'మళ్లీ ప్రయత్నించు', 'Continue with HTTP': 'HTTPతో కొనసాగు', Remove: 'తొలగించు', Save: 'సేవ్ చేయి',
};
if (typeof module !== 'undefined') module.exports = TELUGU;
