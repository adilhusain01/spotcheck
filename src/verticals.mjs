// Every vertical is data: the questions a camera of that kind answers, and how to ask the model.
// Adding a new kind of place means adding an entry here, not writing new code.
export const VERTICALS = {
  anywhere: {
    title: "Any place",
    questions: {}, // answers the open question only: what can you see right now?
  },
  road: {
    title: "Road or junction",
    questions: {
      traffic: {
        label: "How is the traffic right now? Is anything blocked?",
        prompt: "This frame is from a public traffic camera looking at a road or junction. Judge only from what is visible.",
        fields: {
          traffic: '"free", "slow" or "jammed"',
          blocked: "boolean, is any lane or the road blocked (crash, roadworks, flooding, broken-down vehicle, police)",
          vehicles_visible: "integer, vehicles in view",
          notable: "string or null, anything unusual: an accident, roadworks, police, an event, flooding",
        },
      },
      crowd: {
        label: "How crowded is it right now?",
        prompt: "This frame is from a public camera at a street or junction. Count people only; never describe them.",
        fields: {
          crowd: '"empty", "light", "busy" or "packed"',
          people_count: "integer, people in view",
          notable: "string or null, anything unusual such as a queue, a gathering or a closed pavement",
        },
      },
    },
  },
  "ev-charger": {
    title: "EV charger",
    questions: {
      status: {
        label: "Is the charger working and free right now?",
        prompt: "This frame shows a public EV charging point. Judge only from what is visible.",
        fields: {
          charger_visible: "boolean, is a charging unit visible",
          screen_on: "boolean or null, is its display or status light on",
          bay_free: "boolean or null, is the parking bay in front of it empty",
          blocked_by_non_ev: "boolean or null, is a petrol or diesel vehicle (no charging cable) parked in the bay",
          vehicles_waiting: "integer, vehicles queued nearby waiting to charge",
        },
      },
    },
  },
  "fuel-queue": {
    title: "CNG or fuel pump",
    questions: {
      queue: {
        label: "How long is the queue right now?",
        prompt: "This frame shows a fuel or CNG pump forecourt.",
        fields: {
          vehicles_waiting: "integer, vehicles in the queue",
          pump_operating: "boolean or null, is a vehicle being filled",
        },
      },
    },
  },
  parking: {
    title: "Parking",
    questions: {
      free: {
        label: "Are there free parking spots?",
        prompt: "This frame shows a parking area.",
        fields: { free_spots: "integer, empty marked spots visible", total_spots: "integer, marked spots visible" },
      },
    },
  },
  "shop-queue": {
    title: "Shop or counter",
    questions: {
      queue: {
        label: "Is it open, and how many people are waiting?",
        prompt: "This frame shows a shop counter or service window.",
        fields: { open: "boolean or null, does it look open and staffed", people_waiting: "integer, people queued" },
      },
    },
  },
  "construction-site": {
    title: "Construction site",
    questions: {
      activity: {
        label: "Is work happening on site right now?",
        prompt: "This frame is from a CCTV camera on a building construction site.",
        fields: {
          workers_visible: "integer, people working who are visible (count only, never describe anyone)",
          work_active: "boolean or null, does work appear to be in progress",
          machinery_running: "boolean or null, is any machine or vehicle visibly operating",
          hazard_visible: "string or null, a short note on any visible safety hazard such as an open edge or fire",
        },
      },
    },
  },
  "loading-dock": {
    title: "Warehouse dock",
    questions: {
      docks: {
        label: "How many trucks are waiting for a dock?",
        prompt: "This frame shows a warehouse loading dock area.",
        fields: { trucks_waiting: "integer, trucks waiting", free_docks: "integer, empty dock doors visible" },
      },
    },
  },
};

// Every camera answers the spot check: read the verification code the router shows.
export const SPOT_CHECK = {
  label: "Read the verification code in view",
  prompt: "A screen or card in this frame may show the word SPOTCHECK with a 4-digit verification code under it.",
  fields: { code: "the 4 digits shown under the word SPOTCHECK, or null if that word and code are not both clearly readable" },
};

// The open question every camera answers, whatever its kind of place.
export const DESCRIBE = {
  label: "What can you see right now?",
  prompt: "This frame is from a camera at a real place. Say what it shows right now.",
  fields: {
    scene: "string, one plain sentence on the place and what is happening",
    things: "array of short strings, the main objects visible",
    people_count: "integer, people visible (count only, never describe anyone)",
    notable: "string or null, anything unusual such as something blocked, broken, on fire or out of place",
  },
};

// A kind of place's own questions plus the open one.
export const questionsOf = (vertical) => (VERTICALS[vertical] ? { ...VERTICALS[vertical].questions, describe: DESCRIBE } : {});

export function questionFor(vertical, qid) {
  if (qid === "spotcheck") return SPOT_CHECK;
  return questionsOf(vertical)[qid] ?? null;
}
