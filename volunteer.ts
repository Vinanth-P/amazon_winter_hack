// Only presentation changes language. API values, filter keys and account IDs stay stable.
const messages = new Map(Object.entries({
  "Volunteer arrived": "स्वयंसेवक पहुँच गए", "Arrival cancelled": "आगमन रद्द हुआ",
  "Street reports": "सड़क पर मदद की रिपोर्ट", "Loading reports…": "रिपोर्ट लोड हो रही हैं…",
  "Street spot": "सड़क पर पड़ाव", "Directions": "रास्ता देखें",
  "Street report verified": "रिपोर्ट की पुष्टि हुई", "Street report closed": "रिपोर्ट बंद हुई",
  "Report dismissed": "रिपोर्ट हटा दी गई", "Removed from the map": "नक्शे से हटा दिया गया",
  "Nobody at the street spot": "पड़ाव पर कोई नहीं मिला",
  "Finding your position…": "आपकी जगह खोज रहे हैं…", "I’m here · Verify": "मैं यहाँ हूँ · पुष्टि करें",
  "Share your position once to verify within 200 m of this spot.": "पुष्टि के लिए इस जगह से 200 मीटर के अंदर अपनी लोकेशन एक बार साझा करें।",
  "Turn on location to verify from the spot.": "यहाँ से पुष्टि करने के लिए लोकेशन चालू करें।",
  "Go within 200 m of the report to verify it.": "पुष्टि के लिए बताई गई जगह से 200 मीटर के अंदर जाएँ।",
  "No reports left to verify.": "जाँच के लिए कोई रिपोर्ट बाकी नहीं है।",
  "Street reports unavailable. Try again.": "रिपोर्ट नहीं मिलीं। फिर कोशिश करें।",
  "40 street stops are active. Finish a stop before verifying another report.": "अभी 40 पड़ाव सक्रिय हैं। अगली रिपोर्ट की पुष्टि से पहले एक पड़ाव पर डिलीवरी पूरी करें।",
  "This report has expired.": "इस रिपोर्ट की समय सीमा पूरी हो गई है।",
  "This report was already verified, dismissed or has expired.": "इस रिपोर्ट की पुष्टि हो गई है, इसे हटा दिया गया है या इसकी समय सीमा पूरी हो गई है।",
  "Delivery requests": "सामान की माँग", "Requests by stop": "पड़ाव के अनुसार माँग",
  "Search pickup or stop": "संग्रह केंद्र या पड़ाव खोजें", "Search stop or item": "पड़ाव या सामान खोजें",
  "Pickups": "पिकअप", "Inventory": "स्टॉक", "My runs": "मेरी यात्राएँ",
  "Shelters": "आश्रय", "Activity": "गतिविधि", "Workspace": "कार्यस्थल",
  "New Delhi, India": "नई दिल्ली, भारत", "Winter relief network": "शीतकालीन राहत नेटवर्क",
  "Volunteer": "स्वयंसेवक", "Coordinator": "समन्वयक", "Shelter": "आश्रय",
  "Waiting for a coordinator to approve you": "समन्वयक की मंज़ूरी का इंतज़ार है",
  "You signed up as a volunteer. You can browse pickups while you wait. If you work at a shelter, ask the coordinator to assign you to it.": "आपने स्वयंसेवक के रूप में खाता बनाया है। मंज़ूरी तक आप पिकअप देख सकते हैं। अगर आप किसी आश्रय में काम करते हैं, तो समन्वयक से अपना खाता उस आश्रय से जोड़ने को कहें।",
  "Your access is turned off. Ask your coordinator.": "आपकी पहुँच बंद है। अपने समन्वयक से बात करें।",
  "Account": "खाता", "Sign out": "साइन आउट करें", "Switch role": "भूमिका बदलें",
  "Open another session": "दूसरा सत्र खोलें", "Try a solo practice run": "अकेले अभ्यास करें",
  "Use light mode": "लाइट मोड चुनें", "Use dark mode": "डार्क मोड चुनें",
  "Activity history": "गतिविधि का इतिहास", "Close": "बंद करें", "Live": "लाइव",
  "Find a pickup": "पिकअप खोजें", "Shelter requests": "आश्रयों की माँग",
  "Search pickup or shelter": "संग्रह केंद्र या आश्रय खोजें", "Search shelter or item": "आश्रय या सामान खोजें",
  "Item category": "सामान का प्रकार", "All items": "सभी सामान", "Item": "सामान",
  "Blankets": "कंबल", "Jackets": "जैकेट", "Urgent": "तत्काल",
  "No matches found.": "कोई परिणाम नहीं मिला।", "Clear filters": "फ़िल्टर हटाएँ",
  "Claim pickup": "पिकअप बुक करें", "Confirm pickup": "सामान ले लिया है", "Release claim": "बुकिंग छोड़ें",
  "Keep claim": "बुकिंग रखें", "Confirm release": "बुकिंग छोड़ने की पुष्टि करें",
  "Reconnecting": "फिर से कनेक्ट हो रहे हैं", "Busy, retrying": "सर्वर व्यस्त है। फिर से कोशिश कर रहे हैं।",
  "Finish or release your current pickup first.": "पहले अपना मौजूदा पिकअप पूरा करें या उसकी बुकिंग छोड़ें।",
  "No full bundles match open requests yet.": "अभी कोई पूरा बंडल मौजूदा माँग से मेल नहीं खाता।",
  "Pickup": "संग्रह केंद्र", "Collection point": "संग्रह केंद्र", "Collection points": "संग्रह केंद्र",
  "Available": "उपलब्ध", "Reserved": "बुक किया गया", "In transit": "रास्ते में",
  "Delivered": "पहुँचाया गया", "Donated": "दान में मिला", "Returned": "वापस किया गया",
  "Released": "बुकिंग रद्द", "In custody": "आपके पास", "Receipt": "रसीद",
  "All": "सभी", "Active": "जारी", "Receipts": "रसीदें", "Run status": "यात्रा की स्थिति",
  "All statuses": "सभी स्थितियाँ", "No matching runs yet.": "ऐसी कोई यात्रा नहीं मिली।",
  "Inventory by item": "सामान के अनुसार स्टॉक", "Bundle allocation": "बंडल का बँटवारा",
  "Requests by shelter": "आश्रय के अनुसार माँग", "Incoming share of request": "माँग का कितना हिस्सा रास्ते में है",
  "Needs attention": "ध्यान दें", "No urgent shortages or route changes right now.": "अभी कोई तत्काल ज़रूरत या रास्ते में बदलाव नहीं है।",
  "Run details": "यात्रा का विवरण", "Custody history": "सामान किसके पास रहा", "Track donation": "दान की स्थिति देखें",
  "Shelter needs changed · Review your route": "आश्रय की माँग बदली है · रास्ता जाँचें",
  "Accept new route": "नया रास्ता स्वीकार करें", "Confirm return": "वापसी की पुष्टि करें",
  "At handoff, ask each shelter to confirm receipt.": "सामान सौंपते समय हर आश्रय से रसीद की पुष्टि करवाएँ।",
  "Offline · Showing saved data. Actions paused until reconnection.": "इंटरनेट नहीं है। सहेजी गई जानकारी दिख रही है। कनेक्शन आने तक बदलाव नहीं कर सकते।",
  "Demo data · Fictional locations and volunteers": "डेमो · स्थान और स्वयंसेवक काल्पनिक हैं",
  "Pickup claimed": "पिकअप बुक हो गया", "Claim released": "बुकिंग रद्द हो गई", "Claim expired": "बुकिंग का समय खत्म हुआ",
  "Route updated": "रास्ता बदल गया", "On the way": "रास्ते में", "Return confirmed": "वापसी की पुष्टि हुई",
  "Delivery confirmed": "सामान मिलने की पुष्टि हुई", "Donation added": "दान दर्ज हुआ", "Request updated": "माँग बदली गई",
  "Point added": "संग्रह केंद्र जोड़ा गया", "Point updated": "संग्रह केंद्र बदला गया",
  "Place added": "जगह जोड़ी गई", "Place updated": "जगह की जानकारी बदली गई",
  "Place retired": "जगह बंद की गई", "Place details": "जगह की जानकारी",
  "Demand changed": "माँग बदल गई", "Stock released": "सामान फिर उपलब्ध है",
  "Already claimed. Choose another pickup below.": "यह पिकअप कोई और बुक कर चुका है। नीचे दूसरा पिकअप चुनें।",
  "Request changed. Choose another match.": "माँग बदल गई। दूसरा पिकअप चुनें।",
  "This changed. Refresh and try again.": "जानकारी बदल गई। पेज रीफ़्रेश करके फिर कोशिश करें।",
  "Run changed. Review the latest allocation.": "यात्रा बदल गई। नया बँटवारा देखें।",
  "Route changed. Review the new suggestion.": "रास्ता बदल गया। नया सुझाव देखें।",
  "Only the assigned volunteer can do this": "यह काम केवल चुना गया स्वयंसेवक कर सकता है।",
  "No confirmation received. Check the board before retrying.": "पुष्टि नहीं मिली। फिर कोशिश करने से पहले बोर्ड जाँचें।",
  "This run is no longer on the board. Showing the latest data.": "यह यात्रा अब बोर्ड पर नहीं है। नई जानकारी दिखाई जा रही है।",
  "Paharganj Shelter": "पहाड़गंज आश्रय", "Yamuna Night Shelter": "यमुना रैन बसेरा",
  "Mandir Marg Home": "मंदिर मार्ग आश्रय", "Nizamuddin Shelter": "निज़ामुद्दीन आश्रय",
  "Gole Market Home": "गोल मार्केट आश्रय", "Karol Bagh Hub": "करोल बाग केंद्र",
  "Lodhi Road Centre": "लोधी रोड केंद्र", "Rajendra Place": "राजेंद्र प्लेस", "Daryaganj Hub": "दरियागंज केंद्र",
  "Same stop": "एक ही पड़ाव", "Same pickup point": "एक ही संग्रह केंद्र", "On another run": "दूसरी यात्रा पर",
}));

export function hindi(text: string): string {
  return messages.get(text) ?? text.replace(/^Jackets · /, "जैकेट · ").replace(/^Street spot · /, "सड़क पर पड़ाव · ");
}

// Server activity details include names, quantities and optional jacket sizes.
export function hindiEvent(text: string) {
  return text.split(" · ").map(part => hindi(part)
    .replace(/^(\d+) (?:person|people)$/, "$1 लोग")
    .replace(/^(\d+) back in stock at (.+)$/, (_, q, point) => hindi(point) + " पर " + q + " फिर उपलब्ध हैं")
    .replace(/\bblankets\b/gi, "कंबल")
    .replace(/\bjackets\b/gi, "जैकेट")
    .replace(/^(\d+) reassigned$/, "$1 के लिए नया आश्रय तय हुआ")
    .replace(/^(\d+) at (.+)$/, (_, q, point) => hindi(point) + " पर " + q)
  ).join(" · ");
}
