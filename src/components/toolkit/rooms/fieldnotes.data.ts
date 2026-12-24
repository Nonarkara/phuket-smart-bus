/** The record behind Field notes: the meetings, the people, the toolkit document and every source. */
const HISTORY = `${import.meta.env.BASE_URL}toolkit/history/`;
const FIELD = `${import.meta.env.BASE_URL}toolkit/field-notes/`;

export type Photo = { src: string; alt: string; caption: string };
export type Station = { id: string; date: string; place: string; title: string; summary: string; detail?: string; photos?: Photo[]; quotes?: { who: string; text: string }[] };
type TeamGroup = { team: string; caveat?: string; people: { name: string; org?: string; note?: string }[] };
export type RefKind = "papers" | "reports" | "data" | "programme" | "money";
type Reference = { kind: RefKind; text: string; meta: string; href: string };

export const STATIONS: Station[] = [
  {
    id: "origins",
    date: "Nov 2021",
    place: "Virtual · the pairing",
    title: "Two cities are paired",
    summary: "Washington paired Phuket with Las Vegas, two places that live on visitors. The plan for the work was written by both cities, and everyone who runs, licenses or depends on Phuket’s transport was asked to comment.",
    detail: "On 19 November 2021, Roshan Desai (USDOT) informed Phuket officials of the partnership. The January 2022 kick-off established the peer-city structure. By 28 January, Roshan circulated a draft workplan. On 20 February, Non delivered consolidated comments: 'I made sure to speak with all key stakeholders in order to compile these comments.' Roshan thanked him — the workplan was jointly revised, not imposed.",
    photos: [
      { src: `${FIELD}singapore-2022.jpg`, alt: "The U.S.-ASEAN Smart Cities Partnership booth in Singapore, 2022", caption: "Singapore · 2022 · the partnership's public face — the U.S.-ASEAN Smart Cities booth" }
    ],
    quotes: [
      { who: "Roshan Desai, USDOT — after the January 2022 kick-off", text: "The presentations and remarks delivered gave us all a better understanding of how to effectively move this partnership forward." },
      { who: "Dr Non, to USDOT — 20 February 2022", text: "I made sure to speak with all key stakeholders in order to compile these comments." }
    ]
  },
  {
    id: "jakarta",
    date: "Dec 2022",
    place: "Jakarta, Indonesia",
    title: "Everyone meets for the first time",
    summary: "Eight cities came to the first workshop. Phuket was represented by Dr Non, Pracha Asawateera and Ton Jaitong.",
    detail: "USDOT described the workshop's objectives: advancing city-pair workplans, strengthening understanding of smart mobility, creating networking opportunities among ASEAN and U.S. officials, and accelerating implementation. Non and Pracha presented Phuket's mobility challenges, smart-city ambitions and the partnership's goals. Non positioned Phuket as a tourism-intensive city and a place to try new kinds of transport. Ahead of Jakarta, Non supplied biography information, staff profiles and descriptions of Phuket Smart City initiatives. The workshop attachments included formal invitation letters, agendas, city presentation templates and participant briefing packages.",
    photos: [
      { src: `${HISTORY}jakarta-2022.jpg`, alt: "USDOT Smart Mobility Workshop participants in Jakarta, December 2022", caption: "Jakarta · December 2022 · the first in-person workshop" }
    ]
  },
  {
    id: "los-angeles",
    date: "Jul 2023",
    place: "Los Angeles, USA",
    title: "The first sketches of a traveller",
    summary: "The Los Angeles workshop followed a trip from the first plan to the last step. Its exercises on kinds of traveller shaped the survey in Phuket.",
    detail: "Roshan stated the objective was to 'continue conversations begun in Jakarta, advance city-pair workplans and strengthen relationships between U.S. and ASEAN cities.' Agenda materials covered stakeholder participation, community engagement, transit coordination and user experience. The Complete Trip Framework explored mobility from trip planning through navigation, transfers, accessibility, payments and final-destination arrival. Breakout exercises asked participants to analyse business travelers, tourists, transportation preferences, modal choices, accessibility concerns and mobility data gaps. These discussions substantially influenced the eight personas that later emerged from the Phuket survey.",
    photos: [
      { src: `${HISTORY}los-angeles-2023.jpg`, alt: "USDOT Smart Mobility Workshop in Los Angeles, July 2023", caption: "Los Angeles · July 2023 · transit service design on a flipchart" },
      { src: `${HISTORY}la-bike-tour-2023.jpg`, alt: "LA bike tour during the USDOT workshop, 2023", caption: "Los Angeles · July 2023 · bike tour — first-mile/last-mile is not an abstract concept" }
    ]
  },
  {
    id: "phuket-workshop",
    date: "Mar 2024",
    place: "Phuket, Thailand",
    title: "The workshop comes to Phuket",
    summary: "The Governor, the industry association, Grab, scooter companies and tourism groups joined. Cable cars, shared rides and small vehicles were all discussed.",
    detail: "Roshan coordinated workshop agendas, transportation logistics, speaker invitations and site visits. Email records show planned participation by the Phuket Governor, the Phuket Sustainable Foundation, the Phuket Industry Association, Grab, e-scooter operators, tourism stakeholders and public agencies. Topics included tourism mobility, smart mobility for tourism, cable car concepts, ridesharing, micromobility and sustainability. Roshan specifically allocated time for 'DEPA's role in Thailand and Phuket around mobility and transportation' — depa had become the central Thai institutional partner.",
    photos: [
      { src: `${HISTORY}phuket-2023.jpg`, alt: "Phuket city systems field workshop, 2024", caption: "Phuket · March 2024 · back on the island" }
    ],
    quotes: [
      { who: "Roshan Desai, USDOT — workshop agenda allocation", text: "DEPA's role in Thailand and Phuket around mobility and transportation." }
    ]
  },
  {
    id: "boston",
    date: "Sep 2024",
    place: "Boston, USA",
    title: "A hard look at the survey",
    summary: "Dr Non argued that residents were tired of questionnaires, and that watching people travel would explain what a form could not. The survey changed as a result.",
    detail: "Roshan described Boston as the fourth workshop, focused heavily on final toolkits, operational recommendations, project implementation and city-pair deliverables. Non was deeply involved in travel planning and workshop participation, managing itinerary conflicts with Smart City Expo Miami and Shanghai commitments. USDOT regarded his participation as strategically important because of his 'expertise and knowledge.' The major intellectual contribution: Non argued that Phuket residents were suffering survey fatigue, that existing studies lacked actionable insights, and that qualitative methods — ethnographic observation, focus groups, user shadowing and stakeholder interviews — should complement questionnaires. This shaped the mixed-methods design that produced the eight personas.",
    photos: [
      { src: `${HISTORY}boston-2024.jpg`, alt: "Boston tour with USDOT, September 2024", caption: "Boston · September 2024 · a wider cohort, a harder standard" },
      { src: `${HISTORY}boston-2024-detail.jpg`, alt: "Boston workshop session, 2024", caption: "Boston · September 2024 · the toolkit takes its final shape" }
    ],
    quotes: [
      { who: "Dr Non — survey methodology critique, Boston 2024", text: "Phuket residents were suffering survey fatigue. Existing studies lacked actionable insights. Qualitative methods — ethnographic observation, focus groups, user shadowing — should complement questionnaires. Stakeholder engagement was essential. Incentives could improve participation." }
    ]
  },
  {
    id: "survey",
    date: "Late 2024",
    place: "Phuket · the fieldwork",
    title: "Asking the riders, and the people who never ride",
    summary: "A survey of about US$20,000 along the Patong corridor and a workshop of about US$5,000 with regulators, operators and hotels. They found eight kinds of traveller and ranked fifteen things to do.",
    detail: "The travel survey cost approximately $20,000, including $4,000 for survey design and development, $8,000 for the survey fee and $8,000 for respondent incentives. The co-design workshop cost approximately $5,000, including $1,500 for pre-workshop preparation and $3,500 for direct implementation. The workshop convened the Department of Land Transport Phuket, Phuket City Development (PKCD), Phuket Mahanakorn, the Phuket PAO, the Federation of Thai Industries, the Patong Hotel Association and the Thai Hotels Association Southern Chapter. The impact–effort framework produced fifteen recommendations spanning boarding convenience, service frequency, timetable transparency, driver training, digital integration, route design and first–last mile connectivity."
  },
  {
    id: "suspension",
    date: "27 Jan 2025",
    place: "Distributed · the pause",
    title: "The programme is paused, and the work goes on",
    summary: "A review of foreign assistance paused every activity, and a workshop planned in Cambodia was postponed. In Phuket the team kept building.",
    detail: "Roshan informed participants that new U.S. Executive Orders required review of foreign assistance programs; all USDOT Smart Mobility Program activities were immediately paused; meetings and workshops were suspended; the planned Cambodia workshop was postponed. Non responded by emphasising the value of ASEAN-U.S. collaboration, the importance of mobility innovation, the willingness to provide evidence supporting the programme, and the desire to see the partnership resume. The suspension effectively closed the official chapter — but the toolkit was complete, the method was proven, and the system you are reading was built from it.",
    quotes: [
      { who: "Roshan Desai, USDOT — 27 January 2025", text: "New U.S. Executive Orders require review of foreign assistance programs. All USDOT Smart Mobility Program activities are immediately paused." }
    ]
  },
  {
    id: "johor",
    date: "Aug 2025",
    place: "Johor Bahru, Malaysia",
    title: "The cities meet again anyway",
    summary: "Seven months later the teams met in Johor Bahru. The city showed its operations centre, and Phuket showed a working model of its buses. It was the first meeting without Ton.",
    detail: "The August 2025 reunion brought the network back together on Johor's own ground — IRDA hosting, the city's operations centre running live traffic detection on the wall while visitors compared notes on what had actually shipped since Boston. The agenda that once traded workplans now traded working systems. A follow-up in 2026 continued the thread.",
    photos: [
      { src: `${HISTORY}johor-2025.jpg`, alt: "USDOT reunion in Johor Bahru, August 2025", caption: "Johor Bahru · August 2025 · the reunion" },
      { src: `${FIELD}johor-usdot-2025.jpg`, alt: "Johor Bahru's screen wall welcoming the U.S. Department of Transportation, 2025", caption: "Johor Bahru · 2025 · the city welcomes USDOT" },
      { src: `${FIELD}johor-ops-2025.jpg`, alt: "Inside Johor Bahru's Intelligent Operations Centre during the USDOT visit, August 2025", caption: "Johor Bahru · 12 August 2025 · inside the Intelligent Operations Centre" }
    ]
  }
];

export const PEOPLE_BY_TEAM: TeamGroup[] = [
  {
    team: "USDOT · Programme management",
    people: [
      { name: "Joseph Traini", org: "USDOT OST" },
      { name: "Stephanie Fischer", org: "Volpe" },
      { name: "Roshan Desai", org: "USDOT OST" },
      { name: "Anthony Jones", org: "Volpe" },
      { name: "Kate Casey", org: "OST" },
      { name: "Jonathan Robison", org: "Volpe" },
      { name: "Hoamy Tran", org: "Volpe" },
      { name: "Steven Wagner", org: "OST" }
    ]
  },
  {
    team: "Phuket, Thailand",
    people: [
      { name: "Non Arkaraprasertkul", org: "depa · Phuket partnership lead" },
      { name: "Pracha Asawateera" },
      { name: "Supakorn Siddhichai" },
      { name: "Ton Jaitong", org: "Team Leader, depa Southern Office", note: "colleague and friend" },
      { name: "Rutchanee Gullayanon" }
    ]
  },
  {
    team: "Las Vegas, USA",
    people: [
      { name: "Andrew Kjellman" },
      { name: "David Swallow" },
      { name: "Scott Mazick" }
    ]
  },
  {
    team: "Johor Bahru, Malaysia",
    people: [
      { name: "Nizam", org: "IRDA" },
      { name: "Maimunah", org: "IRDA" },
      { name: "Suhaimi Mohd Salleh", org: "IRDA" }
    ]
  },
  {
    team: "Jakarta, Indonesia",
    people: [
      { name: "Naya Pandya", org: "JakLingko" },
      { name: "Yasmin Hadi", org: "JSC Lab" },
      { name: "Agus Mubarok", org: "JSC Lab" }
    ]
  },
  {
    team: "Phnom Penh, Cambodia",
    caveat: "City affiliation inferred from distribution-list grouping — not stated directly in the source records.",
    people: [
      { name: "Vannak Seng" },
      { name: "Martin Saram" },
      { name: "Theam Deka" },
      { name: "Kimchhuon Man" },
      { name: "Phanin Ch" },
      { name: "Chanseka" }
    ]
  },
  {
    team: "Portland, USA",
    people: [
      { name: "Malu Wilkinson", org: "Metro" },
      { name: "April Bertelsen", org: "City of Portland" },
      { name: "Kelly Betteridge", org: "Metro" }
    ]
  },
  {
    team: "Los Angeles, USA",
    people: [
      { name: "Andrew Shavit", org: "Metro" },
      { name: "R. Chavez", org: "Metro" },
      { name: "Rubina Ghazarian", org: "City of Los Angeles" },
      { name: "Shirin Sadrpour", org: "City of Los Angeles" }
    ]
  },
  {
    team: "Boston · Research & university partners",
    people: [
      { name: "Marlon Boarnet", org: "USC" },
      { name: "Andre Comandon", org: "USC" },
      { name: "Tom O'Brien", org: "CSULB" },
      { name: "Tyler Reeb", org: "CSULB" }
    ]
  }
];

export const ENDNOTES = [
  {
    n: 1,
    text: "Alexander, L., Jiang, S., Murga, M., & González, M. C. (2015) “Origin–destination trips by purpose and time of day inferred from mobile phone data.” Transportation Research Part C: Emerging Technologies, 58, 240–250. Toole, J. L., Colak, S., Sturt, B., Alexander, L. P., Evsukoff, A., & González, M. C. (2015) “The path most traveled: Travel demand estimation using big data resources.” Transportation Research Part C: Emerging Technologies, 58, 162–177."
  },
  {
    n: 2,
    text: "See, e.g., M. Boarnet, “Land Use, Travel Behavior, and Disaggregate Travel Data,” in Geography of Urban Transportation, 4th ed., G. Giuliano and S. Hanson, Guilford Press, 2017; and M. Boarnet, “Longer View: A Broader Context for Land Use and Travel Behavior, and a Research Agenda,” Journal of the American Planning Association, vol. 77, no. 3, 2011, pp. 197–213; Pronello, C., & Camusso, C. (2011) “Users’ needs and attitudes towards sustainable urban mobility.” Transport Policy, 18(1), 60–65; Stopher, P. R., & Greaves, S. P. (2007) “Household travel surveys: Where are we going?” Transportation Research Part A, 41(5), 367–381."
  },
  {
    n: 3,
    text: "Airports of Thailand Public Company Limited (AOT). Annual Report 2024. Bangkok, Thailand, 2024; Airports of Thailand Public Company Limited (AOT). Annual Report 2025. Bangkok, Thailand, 2025."
  }
];

export const REFERENCES: Reference[] = [
  {
    kind: "papers",
    text: "Piatkowski, D., Lee, J., & USDOT UNLV TRB paper — “Does what happens in Vegas increase pedestrian safety?”",
    meta: "Taylor & Francis Transport Reviews, 2026. NDOT 1997–2023 collision data; 80.8% reduction at Flamingo after pedestrian bridge.",
    href: "https://www.tandfonline.com/doi/full/10.1080/21650020.2026.2652651"
  },
  {
    kind: "papers",
    text: "McFadden, D. — “Economic Choices”",
    meta: "Nobel Prize Lecture, 8 Dec 2000. Discrete-choice theory under every mode-choice model.",
    href: "https://www.nobelprize.org/prizes/economic-sciences/2000/mcfadden/lecture/"
  },
  {
    kind: "papers",
    text: "Ben-Akiva, M. & Lerman, S.R. — Discrete Choice Analysis: Theory and Application to Travel Demand",
    meta: "MIT Press, 1985. The standard textbook translation of discrete-choice theory into travel-mode models.",
    href: "https://mitpress.mit.edu/9780262536400/discrete-choice-analysis/"
  },
  {
    kind: "papers",
    text: "Bursa, B., Mailer, M. & Axhausen, K.W. — “Travel behavior on vacation: transport mode choice of tourists at destinations”",
    meta: "Transportation Research Part A, 166 (2022), pp. 234–261.",
    href: "https://www.sciencedirect.com/science/article/pii/S0965856422002543"
  },
  {
    kind: "papers",
    text: "Eldeeb, G. & Mohamed, M. — “Understanding the Transit Market: A Persona-Based Approach for Preferences Quantification”",
    meta: "Sustainability, 12(9), 3863, 2020. Seven rider personas from 5,238-response Ontario survey.",
    href: "https://www.mdpi.com/2071-1050/12/9/3863"
  },
  {
    kind: "papers",
    text: "Wang, Y., Guo, J., Ceder, A., Currie, G., Dong, W. & Yuan, H. — queueing analysis of balking and reneging transit passengers",
    meta: "Transportation Research Part B: Methodological, 2014. The formal model behind the 60-minute patience threshold.",
    href: "https://www.researchgate.net/publication/261186876"
  },
  {
    kind: "reports",
    text: "Airports of Thailand (AOT) — Annual Report 2025",
    meta: "17.5M HKT passenger movements; 106,585 aircraft movements (2025).",
    href: "https://www.airportthai.co.th/wp-content/uploads/2026/06/ANNUAL-REPORT-2025.pdf"
  },
  {
    kind: "reports",
    text: "C9 Hotelworks — “Phuket Hotel & Tourism Update,” March 2026",
    meta: "C9 reports 17.4M pax in 2025 and the airport at 39% above designed capacity; AOT's own Annual Report 2025 gives 17,474,051 and 40% over, and this site uses AOT's figure.",
    href: "https://c9hotelworks.com/wp-content/uploads/2026/03/Phuket-Hotel-Tourism-Update.pdf"
  },
  {
    kind: "reports",
    text: "WHO Thailand — “Road Safety in Thailand,” 2023 Global Status Report",
    meta: "Death rate 25.4/100k; 18,218 deaths/year; motorcyclists = 83.8% of fatalities.",
    href: "https://www.who.int/thailand/our-work/road-safety"
  },
  {
    kind: "reports",
    text: "Hodges, T. — Public Transportation’s Role in Responding to Climate Change",
    meta: "Federal Transit Administration, 2010. CO₂ methodology basis.",
    href: "https://www.epa.gov/sites/default/files/2016-04/documents/public_transportations_role_in_responding_to_climate_change.pdf"
  },
  {
    kind: "reports",
    text: "Thai Meteorological Department — Phuket station monthly rainfall",
    meta: "TMD 30-year normals. Annual 2,200 mm; 70% May–Oct.",
    href: "https://www.thephuketnews.com/phuket-rainfall-hits-records-98341.php"
  },
  {
    kind: "reports",
    text: "The Nevada Independent — “As passenger counts dwindle on Strip buses…”",
    meta: "RTC FY2019. ~$6M Strip profit 2008–2015; 3.3M trips lost post ride-hailing.",
    href: "https://thenevadaindependent.com/article/as-passenger-counts-dwindle-on-strip-buses-the-rtc-eyes-innovation-while-closely-monitoring-financials"
  },
  {
    kind: "reports",
    text: "RTC Southern Nevada — Fares & Passes",
    meta: "Deuce: $4 single, $8 24-hr, $20 72-hr. 100-seat Enviro500.",
    href: "https://www.rtcsnv.com/ways-to-travel/fares-passes/"
  },
  {
    kind: "data",
    text: "AEROTHAI — Phuket flight-control volume, FY2025",
    meta: "107,157 controlled flight movements; 294/day average; 389 daily maximum. data.go.th.",
    href: "https://data.go.th/dataset/bangkok-fir-all-2568"
  },
  {
    kind: "data",
    text: "Department of Disease Control — Integrated road-death records (3 databases)",
    meta: "Thailand road-death data. data.go.th.",
    href: "https://www.data.go.th/dataset/rtddi"
  },
  {
    kind: "data",
    text: "Ministry of Tourism and Sports — Monthly provincial tourism statistics",
    meta: "data.go.th.",
    href: "https://www.data.go.th/th/dataset/stattourism"
  },
  {
    kind: "data",
    text: "FTA National Transit Database — Annual Database Fare Revenues, 2023",
    meta: "US farebox recovery range 13–36%.",
    href: "https://www.transit.dot.gov/ntd/data-product/2023-annual-database-fare-revenues"
  },
  {
    kind: "programme",
    text: "USASCP — Smart Sustainable Mobility programme record",
    meta: "USDOT / U.S. Department of State.",
    href: "https://www.usascp.org/programs/transportationprogram/"
  },
  {
    kind: "programme",
    text: "METRANS Transportation Consortium — University Partnership Programme",
    meta: "Four city-pair toolkits published 2026.",
    href: "https://www.metrans.org/upp"
  },
  {
    kind: "programme",
    text: "Transit Service Planning for Sustainable Tourism Travel — Insights from Phuket and Las Vegas",
    meta: "USASCP toolkit, 23 pp.",
    href: "https://www.metrans.org/upp"
  },
  {
    kind: "programme",
    text: "TCRP Report 36 — Using Market Segmentation to Increase Transit Ridership",
    meta: "Transportation Research Board / National Academies, 1998.",
    href: "https://onlinepubs.trb.org/onlinepubs/tcrp/tcrp_rpt_36-a.pdf"
  },
  {
    kind: "programme",
    text: "TCRP Report 166 — Premium Transit Services that Affect Choice of Mode",
    meta: "Transportation Research Board / National Academies, 2013.",
    href: "https://nap.nationalacademies.org/catalog/22401/characteristics-of-premium-transit-services-that-affect-choice-of-mode"
  },
  {
    kind: "programme",
    text: "TCRP Synthesis 89 — Public Participation Strategies for Transit",
    meta: "Transportation Research Board / National Academies, 2011.",
    href: "https://www.nationalacademies.org/publications/22865"
  },
  {
    kind: "money",
    text: "World Bank Group — PPP Reference Guide, Version 3, 2024",
    meta: "1.1×–1.5× DSCR covenants.",
    href: "https://ppp.worldbank.org/sites/default/files/2024-08/PPP%20Reference%20Guide%20Version%203.pdf"
  },
  {
    kind: "money",
    text: "Thailand — Act on Private Participation in State Undertaking B.E. 2562 (2019)",
    meta: "Thai PPP framework.",
    href: "https://www.pppthailand.go.th/"
  },
  {
    kind: "money",
    text: "OTP — Thailand clean-mobility funding mechanism, 2017",
    meta: "฿12m EV bus; ฿0.9m annual operating cost.",
    href: "https://www.otp.go.th/uploads/tiny_uploads/ProjectOTP/2560/Project17/4-DevelopmentofaFundingMechanism.pdf"
  },
  {
    kind: "money",
    text: "ADB — Piloting Results-Based Lending for Programs, 2013–2019",
    meta: "19 loans, 11 countries, $4.8bn.",
    href: "https://www.adb.org/documents/piloting-results-based-lending-programs-working-paper"
  },
  {
    kind: "money",
    text: "LSTA — Green Loan Principles (GLP), 2023",
    meta: "Electric buses explicitly eligible.",
    href: "https://www.lsta.org/content/guidance-on-green-loan-principles-glp/"
  },
  {
    kind: "money",
    text: "Bank of Thailand — Monetary Policy Report Q1 2026",
    meta: "7.07% MLR stress benchmark.",
    href: "https://www.bot.or.th/content/dam/bot/documents/en/our-roles/monetary-policy/mpc-publication/monetary-policy-report/MPR_2026_Q1.pdf"
  }
];
