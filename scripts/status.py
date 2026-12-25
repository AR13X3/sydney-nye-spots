"""What anyone needs to know to get in. OFFICIAL = the 49 sites on sydneynewyearseve.com/vantage-points, and the venues' own pages, read 20 Dec 2026:
ticket (free, paid, sold, ballot, soon, late), alcohol (no, byo, sale), toilets, accessible viewing area (0 or how to book it)."""
OFFICIAL={
"Barangaroo Reserve":("free","sale",1,"must register first"),"Birchgrove Park":("free","byo",1,0),"Blues Point Reserve":("sold","no",1,0),"Bradleys Head":("late5","no",1,0),
"Cahill Expressway":("ballot","no",1,"for ticket holders only"),"Campbells Cove":("free","no",1,0),"Circular Quay East":("free","no",1,0),"Circular Quay West":("free","no",1,0),
"Clark Island":("sold","byo",1,0),"Cockatoo Island":("sold","sale",1,0),"Cremorne Point Reserve":("free","no",1,0),"Darling Harbour":("free","no",1,0),
"Dawes Point Park":("free","no",1,0),"Dudley Page Reserve":("sold","sale",1,0),"Duff Reserve":("free","no",1,0),"Dumaresq Reserve":("free","no",1,0),
"Elkington Park":("free","byo",1,0),"Embarkation Park":("free","no",1,0),"Giba Park":("free","byo",1,0),"Goat Island":("sold","byo",1,0),
"Hickson Road Reserve":("free","no",1,0),"Illoura Reserve":("free","byo",1,0),"Lavender Bay Parklands":("free","no",1,0),"Lookes Avenue Reserve":("free","byo",1,0),
"Lower Bradfield Park":("sold","no",1,"at Milsons Point Wharf, fully booked"),"Luna Park":("paid","sale",1,0),"Mary Booth Reserve":("free","no",1,"at Milsons Point Wharf, fully booked"),"McKell Park":("free","no",1,0),
"Mort Bay Park":("free","byo",1,0),"Murray Rose Pool":("free","no",1,0),"North Head":("free","no",1,0),"North Sydney Olympic Pool":("sold","no",1,0),
"Observatory Hill":("free","no",1,0),"Pirrama Park":("free","byo",1,"full, waitlist only"),"Rose Bay Foreshore":("free","no",1,0),"Bennelong Lawn":("free","sale",1,"by ballot only"),
"Fleet Steps":("free","sale",1,"by ballot only"),"Foundation & Friends Picnic":("sold","byo",1,"by ballot only"),"Mrs Macquaries Point":("free","sale",1,"by ballot only"),"Tarpeian Lawn":("free","sale",1,"by ballot only"),
"Shark Island":("sold","byo",1,0),"Simmons Point":("free","byo",0,0),"Strickland Estate":("late","sale",1,0),"Opera House Forecourt":("soon","sale",1,"registration closed"),
"Taronga Zoo":("sold","sale",1,0),"Thornton Park":("free","byo",0,0),"Upper Bradfield Park":("free","no",1,"at Milsons Point Wharf, fully booked"),"Yarranabbe Park":("free","no",1,0),"Yurulbin Park":("free","byo",1,0)}
CLOSED={"Balls Head / Coal Loader":"closed","Bayview Hill Road":"road"}
SAY={"sold":"Ticketed and sold out.","paid":"Paid tickets. Check the venue for what's left.","ballot":"Ballot closed, no tickets left.","soon":"Free, but you need a ticket. Bookings open 10am on 26 December and are expected to run out. None at the door.","late5":"Booked out, but open to anyone after 5pm if not full.","late":"Booked out, but open to anyone after 6pm if not full.","closed":"Closed on New Year's Eve.","road":"Road and foreshore walk closed from 3pm."}
AL={"no":"no alcohol","byo":"you can bring your own alcohol","sale":"alcohol sold there, but you can't bring your own"}
COUNCIL={"Clarkes Point Reserve","Woolwich Lookout"}  # promoted by Hunters Hill Council
MORE={"Waverton Park":"no alcohol, toilets","St Peters Park":"no alcohol, toilets","Kurraba Point / Hodgson Lookout":"no alcohol, portable toilets at Kurraba Reserve","Manns Point":"no alcohol","Christison Park":"no alcohol","Rushcutters Bay Park":"no alcohol"}
def status(name,entry,view):
    """-> (group, headline, facts). group: walk = just turn up, ticket, shut = no way in now, none = can't see the show"""
    o=OFFICIAL.get(name); t=o[0] if o else CLOSED.get(name)
    fills=entry=="no"
    if t in SAY: head=SAY[t]
    elif t=="free": head="Free, no ticket. "+("Fills up, so come early." if fills else "Official site.")
    elif name in COUNCIL: head="Free, no ticket. Run by Hunters Hill Council, not on the official list."
    else: head="Public place, not an official site."+(" Entry on the night is not certain." if entry=="maybe" else "")
    g={"sold":"shut","ballot":"shut","closed":"shut","road":"shut","paid":"ticket","soon":"ticket"}.get(t,"walk")
    if view<2: g="none"; head="Can't see the Bridge fireworks properly. "+head
    f=[]
    if o: f=[AL[o[1]],"toilets" if o[2] else "no toilets"]+(["accessible viewing area "+o[3]] if o[3] else [])
    return g,head,", ".join(f) or MORE.get(name,"")
