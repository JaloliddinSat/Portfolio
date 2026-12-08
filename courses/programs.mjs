// Requirement data for the course planner. Everything here is public Waterloo
// calendar information; the personal plan itself lives only in R2.
//
// Requirement kinds (evaluated by plan-engine.mjs):
//   pick       — n of `options`; each option is a list of equivalent codes.
//                `distinctSubjects` needs the picked courses to use different subjects.
//   filter     — n courses matching subjects / levels / an explicit `from` list,
//                optionally with `minDistinctSubjects` and `minAtLevel`.
//   concentration — n non-math courses from one subject, `minAbove` at a level.
//   units, average, failed, workTerms, pd, pdTiming — degree and co-op rules.

export const MATH_SUBJECTS = ["ACTSC", "AMATH", "CO", "CS", "MATBUS", "MATH", "MTHEL", "PMATH", "STAT"];

// Cross-listed courses count as one another.
export const CROSS_LISTS = [
  ["AMATH 242", "CS 371"],
  ["ENGL 378", "MTHEL 300"],
  ["AMATH 382", "BIOL 382"],
  ["AMATH 331", "PMATH 331"],
  ["AMATH 332", "PMATH 332"],
  ["CO 481", "CS 467", "PHYS 467"],
];

const LIST_1 = ["COMMST 100", "COMMST 223", "EMLS 101R", "EMLS 102R", "EMLS 129R", "ENGL 109", "ENGL 129R"];
const LIST_2 = [
  "COMMST 225", "COMMST 227", "COMMST 228", "EMLS 103R", "EMLS 104R", "EMLS 110R",
  "ENGL 101B", "ENGL 108B", "ENGL 108D", "ENGL 119", "ENGL 208B", "ENGL 209",
  "ENGL 210E", "ENGL 210F", "ENGL 378",
];

const one = (...codes) => codes.map((code) => [code]);

const CM_CORE = [
  ["AMATH 342"], ["CO 353", "CO 367"], ["CS 475"], ["PMATH 370"], ["STAT 340", "STAT 341"],
];
const CM_ELECTIVES = [
  "AMATH 343", "AMATH 382", "AMATH 383", "AMATH 391", "AMATH 442", "AMATH 455", "AMATH 477",
  "CO 351", "CO 370", "CO 372", "CO 450", "CO 452", "CO 454", "CO 456", "CO 463", "CO 466",
  "CO 471", "CO 485", "CO 487", "CS 341", "CS 431", "CS 451", "CS 466", "CS 476", "CS 479",
  "CS 480", "CS 482", "CS 485", "CS 487", "STAT 440", "STAT 441", "STAT 442", "STAT 444",
];

export const DEGREE = {
  id: "bmath",
  name: "BMath degree",
  short: "BMath",
  requirements: [
    { id: "units", kind: "units", scope: "all", min: 20, title: "20.0 units in total" },
    { id: "math-units", kind: "units", scope: "math", min: 10.5, title: "10.5 units of math courses" },
    { id: "nonmath-units", kind: "units", scope: "nonmath", min: 5, title: "5.0 units of non-math courses" },
    { id: "average", kind: "average", min: 60, title: "Cumulative average of 60% or more" },
    { id: "failed", kind: "failed", max: 2, title: "No more than 2.0 failed units" },
    { id: "comm-1", kind: "pick", n: 1, options: LIST_1.map((code) => [code]), title: "Communication: one course from List 1" },
    {
      id: "comm-2", kind: "pick", n: 1, options: [...LIST_1, ...LIST_2].map((code) => [code]),
      title: "Communication: one more from List 1 or List 2",
    },
    { id: "cs1", kind: "pick", n: 1, options: [["CS 115", "CS 135", "CS 145"]], title: "CS 115, 135 or 145" },
    { id: "cs2", kind: "pick", n: 1, options: [["CS 116", "CS 136", "CS 146"]], title: "CS 116, 136 or 146" },
    { id: "algebra", kind: "pick", n: 1, options: [["MATH 135", "MATH 145"]], title: "MATH 135 or 145" },
    { id: "linalg1", kind: "pick", n: 1, options: [["MATH 106", "MATH 136", "MATH 146"]], title: "MATH 106, 136 or 146" },
    { id: "calc1", kind: "pick", n: 1, options: [["MATH 127", "MATH 137", "MATH 147"]], title: "MATH 127, 137 or 147" },
    { id: "calc2", kind: "pick", n: 1, options: [["MATH 128", "MATH 138", "MATH 148"]], title: "MATH 128, 138 or 148" },
    { id: "linalg2", kind: "pick", n: 1, options: [["MATH 235", "MATH 245"]], title: "MATH 235 or 245" },
    {
      id: "calc3-combo", kind: "pick", n: 1, options: [["MATH 237", "MATH 239", "MATH 247", "MATH 249"]],
      title: "MATH 237, 239, 247 or 249",
    },
    { id: "prob", kind: "pick", n: 1, options: [["STAT 230", "STAT 240"]], title: "STAT 230 or 240" },
    { id: "stats", kind: "pick", n: 1, options: [["STAT 231", "STAT 241"]], title: "STAT 231 or 241" },
  ],
};

export const COOP = {
  id: "coop",
  name: "Co-op",
  short: "Co-op",
  requirements: [
    { id: "work-terms", kind: "workTerms", min: 5, title: "Five credited work terms" },
    { id: "pd-count", kind: "pd", min: 5, title: "Five PD courses" },
    { id: "pd-timing", kind: "pdTiming", title: "PD1 before the first work term, PD11 during it" },
  ],
};

export const MAJORS = [
  {
    id: "cm",
    name: "Computational Mathematics",
    short: "CM",
    requirements: [
      { id: "calc3", kind: "pick", n: 1, options: [["MATH 237", "MATH 247"]], title: "MATH 237 or 247" },
      { id: "combo", kind: "pick", n: 1, options: [["MATH 239", "MATH 249"]], title: "MATH 239 or 249" },
      {
        id: "cm-all", kind: "pick", n: 3, options: [["AMATH 242", "CS 371"], ["CS 230"], ["CS 234"]],
        title: "AMATH 242/CS 371, CS 230 and CS 234",
      },
      {
        id: "foundation", kind: "pick", n: 2, distinctSubjects: true,
        options: [
          ["AMATH 250", "AMATH 251", "AMATH 350"], ["CO 250", "CO 255"],
          ["CS 245", "CS 245E", "PMATH 330"], ["CS 246", "CS 246E"],
        ],
        title: "Two foundational courses, different subjects",
        detail: "AMATH 250/251/350, CO 250/255, CS 245/PMATH 330, CS 246",
      },
      {
        id: "core", kind: "pick", n: 2, options: CM_CORE,
        title: "Two core courses",
        detail: "AMATH 342, CO 353/367, CS 475, PMATH 370, STAT 340/341",
      },
      {
        id: "cm-additional", kind: "filter", n: 4, from: [...CM_CORE.flat(), ...CM_ELECTIVES],
        minDistinctSubjects: 2, minAtLevel: { level: 400, count: 2 },
        title: "Four more from the core or elective lists",
        detail: "At least two subjects and at least two 400-level courses",
      },
      {
        id: "concentration", kind: "concentration", n: 3, minAbove: { level: 200, count: 1 },
        subjects: [
          "AE", "BIOL", "BME", "CHE", "CHEM", "CIVE", "EARTH", "ECE", "ECON", "ENVE", "GEOE",
          "ME", "MNS", "MSCI", "MTE", "NE", "PHYS", "SYDE",
        ],
        title: "Three non-math courses from one subject",
        detail: "One at the 200 level or above (e.g. ECON, PHYS, BIOL)",
      },
    ],
  },
  {
    id: "stat",
    name: "Statistics",
    short: "STAT",
    requirements: [
      { id: "calc3", kind: "pick", n: 1, options: [["MATH 237", "MATH 247"]], title: "MATH 237 or 247" },
      {
        id: "stat-all", kind: "pick", n: 5,
        options: [["ENGL 378", "MTHEL 300"], ["STAT 330"], ["STAT 331"], ["STAT 332"], ["STAT 333"]],
        title: "ENGL 378, STAT 330, 331, 332 and 333",
      },
      {
        id: "stat-one-of", kind: "pick", n: 1,
        options: [["MATH 239", "MATH 249", "AMATH 231", "AMATH 242", "CS 371", "AMATH 250", "AMATH 251", "AMATH 350"]],
        title: "One of MATH 239, AMATH 231, AMATH 242, AMATH 250…",
      },
      { id: "stat-400", kind: "filter", n: 2, subjects: ["STAT"], minLevel: 400, title: "Two 400-level STAT courses" },
      { id: "stat-300", kind: "filter", n: 1, subjects: ["STAT"], minLevel: 300, title: "One more 300- or 400-level STAT course" },
      {
        id: "stat-extra", kind: "filter", n: 1, anyOf: [{ subjects: ["STAT"], minLevel: 400 }, { from: ["CS 457", "CS 485", "CS 486"] }],
        title: "One more 400-level STAT, or CS 457, 485, 486",
      },
      {
        id: "stat-math-300", kind: "filter", n: 4, subjects: MATH_SUBJECTS, minLevel: 300,
        title: "Four more 300- or 400-level math courses",
      },
      { id: "stat-math", kind: "filter", n: 3, subjects: MATH_SUBJECTS, title: "Three more math courses" },
    ],
  },
  {
    id: "co",
    name: "Combinatorics & Optimization",
    short: "C&O",
    requirements: [
      { id: "combo", kind: "pick", n: 1, options: [["MATH 239", "MATH 249"]], title: "MATH 239 or 249" },
      { id: "opt", kind: "pick", n: 1, options: [["CO 250", "CO 255"]], title: "CO 250 or 255" },
      { id: "enum-graph", kind: "pick", n: 1, options: [["CO 330", "CO 342"]], title: "CO 330 or 342" },
      {
        id: "flow", kind: "pick", n: 1,
        options: [["CO 351", "CO 353", "CO 367"]],
        title: "CO 351, 353 or 367",
        detail: "With CO 255: CO 450, 452, 454, 456, 459, 463, 466 or 471 also count",
      },
      { id: "groups", kind: "pick", n: 1, options: [["PMATH 336", "PMATH 347"]], title: "PMATH 336 or 347" },
      {
        id: "co-three", kind: "filter", n: 3,
        from: [
          "CO 330", "CO 331", "CO 342", "CO 351", "CO 353", "CO 367", "CO 430", "CO 431", "CO 432",
          "CO 434", "CO 439", "CO 440", "CO 442", "CO 444", "CO 446", "CO 450", "CO 452", "CO 454",
          "CO 456", "CO 459", "CO 463", "CO 466", "CO 471", "CO 481", "CO 485", "CO 486", "CO 487",
        ],
        title: "Three more CO courses from the list",
      },
      {
        id: "co-analysis", kind: "pick", n: 3,
        options: [
          ["MATH 237", "MATH 247"], ["AMATH 331", "PMATH 331", "PMATH 333"], ["AMATH 332", "PMATH 332"],
          ["CS 462"], ["CS 466"], ["CS 487"], ["PMATH 334", "PMATH 348"], ["PMATH 340"],
        ],
        title: "Three of MATH 237, PMATH 331/333, 332, 334/348, 340…",
      },
      {
        id: "co-300-a", kind: "filter", n: 2, subjects: ["ACTSC", "AMATH", "CS", "MATBUS", "MATH", "PMATH", "STAT"], minLevel: 300,
        title: "Two 300/400-level math courses (not CO)",
      },
      { id: "co-300-b", kind: "filter", n: 1, subjects: MATH_SUBJECTS, minLevel: 300, title: "One more 300/400-level math course" },
      { id: "co-math", kind: "filter", n: 3, subjects: MATH_SUBJECTS, title: "Three more math courses" },
    ],
  },
  {
    id: "amsc",
    name: "Applied Math (Scientific Computing)",
    short: "AM-SC",
    requirements: [
      { id: "calc3", kind: "pick", n: 1, options: [["MATH 237", "MATH 247"]], title: "MATH 237 or 247" },
      {
        id: "amsc-all", kind: "pick", n: 9,
        options: [
          ["AMATH 231"], ["AMATH 242", "CS 371"], ["AMATH 251"], ["AMATH 342"], ["AMATH 442"],
          ["CS 230"], ["CS 234"], ["CS 475"], ["STAT 341"],
        ],
        title: "AMATH 231, 242, 251, 342, 442, CS 230, 234, 475, STAT 341",
      },
      { id: "opt", kind: "pick", n: 1, options: [["CO 250", "CO 255"]], title: "CO 250 or 255" },
      { id: "amath-400", kind: "filter", n: 2, subjects: ["AMATH"], minLevel: 400, title: "Two more 400-level AMATH courses" },
      { id: "amath-300", kind: "filter", n: 2, subjects: ["AMATH"], minLevel: 300, title: "Two more 300/400-level AMATH courses" },
    ],
  },
];

export const DEFAULT_MAJORS = ["cm", "stat"];

export const COURSE_TITLES = {
  "AFM 101": "Introduction to Financial Accounting",
  "AMATH 231": "Calculus 4",
  "AMATH 242": "Introduction to Computational Mathematics",
  "AMATH 250": "Introduction to Differential Equations",
  "AMATH 251": "Introduction to Differential Equations (Advanced)",
  "AMATH 331": "Applied Real Analysis",
  "AMATH 332": "Applied Complex Analysis",
  "AMATH 342": "Computational Methods for Differential Equations",
  "AMATH 343": "Discrete Models in Applied Mathematics",
  "AMATH 350": "Differential Equations for Business and Economics",
  "AMATH 382": "Computational Modelling of Cellular Systems",
  "AMATH 383": "Introduction to Mathematical Biology",
  "AMATH 391": "From Fourier to Wavelets",
  "AMATH 442": "Computational Methods for PDEs",
  "AMATH 455": "Control Theory",
  "AMATH 477": "Stochastic Processes for Applied Mathematics",
  "CO 250": "Introduction to Optimization",
  "CO 255": "Introduction to Optimization (Advanced)",
  "CO 330": "Combinatorial Enumeration",
  "CO 331": "Coding Theory",
  "CO 342": "Introduction to Graph Theory",
  "CO 351": "Network Flow Theory",
  "CO 353": "Computational Discrete Optimization",
  "CO 367": "Nonlinear Optimization",
  "CO 370": "Deterministic OR Models",
  "CO 372": "Portfolio Optimization Models",
  "CO 430": "Algebraic Enumeration",
  "CO 431": "Symmetric Functions",
  "CO 432": "Information Theory and Applications",
  "CO 434": "Combinatorial Designs",
  "CO 439": "Topics in Combinatorics",
  "CO 440": "Topics in Graph Theory",
  "CO 442": "Graph Theory",
  "CO 444": "Algebraic Graph Theory",
  "CO 446": "Matroid Theory",
  "CO 450": "Combinatorial Optimization",
  "CO 452": "Integer Programming",
  "CO 454": "Scheduling",
  "CO 456": "Introduction to Game Theory",
  "CO 459": "Topics in Optimization",
  "CO 463": "Convex Optimization and Analysis",
  "CO 466": "Continuous Optimization",
  "CO 471": "Semidefinite Optimization",
  "CO 481": "Introduction to Quantum Information Processing",
  "CO 485": "The Mathematics of Public-Key Cryptography",
  "CO 486": "Topics in Quantum Information",
  "CO 487": "Applied Cryptography",
  "COMMST 100": "Interpersonal Communication",
  "COMMST 223": "Public Speaking",
  "COMMST 225": "Interviewing",
  "COMMST 227": "Leadership",
  "COMMST 228": "Public Communication",
  "CS 115": "Introduction to Computer Science 1",
  "CS 116": "Introduction to Computer Science 2",
  "CS 135": "Designing Functional Programs",
  "CS 136": "Elementary Algorithm Design and Data Abstraction",
  "CS 145": "Designing Functional Programs (Advanced)",
  "CS 146": "Elementary Algorithm Design (Advanced)",
  "CS 230": "Introduction to Computers and Computer Systems",
  "CS 234": "Data Types and Structures",
  "CS 245": "Logic and Computation",
  "CS 246": "Object-Oriented Software Development",
  "CS 341": "Algorithms",
  "CS 371": "Introduction to Computational Mathematics",
  "CS 431": "Data-Intensive Distributed Analytics",
  "CS 451": "Data-Intensive Distributed Computing",
  "CS 457": "System Performance Evaluation",
  "CS 462": "Formal Languages and Parsing",
  "CS 466": "Algorithm Design and Analysis",
  "CS 475": "Computational Linear Algebra",
  "CS 476": "Numerical Computation for Financial Modeling",
  "CS 479": "Neural Networks",
  "CS 480": "Introduction to Machine Learning",
  "CS 482": "Computational Techniques in Biological Sequence Analysis",
  "CS 485": "Statistical and Computational Foundations of ML",
  "CS 486": "Introduction to Artificial Intelligence",
  "CS 487": "Introduction to Symbolic Computation",
  "ECON 101": "Microeconomics",
  "ECON 102": "Macroeconomics",
  "ECON 206": "Money and Banking",
  "EMLS 101R": "Oral Communications for Academic Purposes",
  "EMLS 102R": "Clear Communication in English Writing",
  "EMLS 129R": "Written Academic English",
  "ENGL 109": "Introduction to Academic Writing",
  "ENGL 119": "Communications in Mathematics and Computer Science",
  "ENGL 129R": "Written Academic English",
  "ENGL 209": "Advanced Academic Writing",
  "ENGL 378": "Professional Communications in Statistics and Actuarial Science",
  "MATH 106": "Applied Linear Algebra 1",
  "MATH 127": "Calculus 1 for the Sciences",
  "MATH 128": "Calculus 2 for the Sciences",
  "MATH 135": "Algebra for Honours Mathematics",
  "MATH 136": "Linear Algebra 1 for Honours Mathematics",
  "MATH 137": "Calculus 1 for Honours Mathematics",
  "MATH 138": "Calculus 2 for Honours Mathematics",
  "MATH 145": "Algebra (Advanced)",
  "MATH 146": "Linear Algebra 1 (Advanced)",
  "MATH 147": "Calculus 1 (Advanced)",
  "MATH 148": "Calculus 2 (Advanced)",
  "MATH 235": "Linear Algebra 2 for Honours Mathematics",
  "MATH 237": "Calculus 3 for Honours Mathematics",
  "MATH 239": "Introduction to Combinatorics",
  "MATH 245": "Linear Algebra 2 (Advanced)",
  "MATH 247": "Calculus 3 (Advanced)",
  "MATH 249": "Introduction to Combinatorics (Advanced)",
  "PD 1": "Career Fundamentals",
  "PD 11": "Processes for Technical Report Writing",
  "PMATH 330": "Introduction to Mathematical Logic",
  "PMATH 333": "Introduction to Real Analysis",
  "PMATH 334": "Introduction to Rings and Fields",
  "PMATH 336": "Introduction to Group Theory with Applications",
  "PMATH 340": "Elementary Number Theory",
  "PMATH 347": "Groups and Rings",
  "PMATH 348": "Fields and Galois Theory",
  "PMATH 370": "Chaos and Fractals",
  "STAT 230": "Probability",
  "STAT 231": "Statistics",
  "STAT 240": "Probability (Advanced)",
  "STAT 241": "Statistics (Advanced)",
  "STAT 330": "Mathematical Statistics",
  "STAT 331": "Applied Linear Models",
  "STAT 332": "Sampling and Experimental Design",
  "STAT 333": "Stochastic Processes 1",
  "STAT 340": "Stochastic Simulation Methods",
  "STAT 341": "Computational Statistics and Data Analysis",
  "STAT 440": "Computational Inference",
  "STAT 441": "Statistical Learning — Classification",
  "STAT 442": "Data Visualization",
  "STAT 444": "Statistical Learning — Advanced Regression",
};

// A rough guide only: the usual earlier courses, so the planner can flag a
// course placed before them. Each inner list is "any one of".
export const PREREQ_HINTS = {
  "MATH 138": [["MATH 137", "MATH 147", "MATH 127"]],
  "MATH 235": [["MATH 136", "MATH 146"]],
  "MATH 237": [["MATH 138", "MATH 148", "MATH 128"], ["MATH 136", "MATH 146", "MATH 106"]],
  "MATH 239": [["MATH 135", "MATH 145"]],
  "CS 136": [["CS 135", "CS 145", "CS 116"]],
  "CS 230": [["CS 136", "CS 146", "CS 116"]],
  "CS 234": [["CS 136", "CS 146", "CS 116"]],
  "CS 246": [["CS 136", "CS 146"]],
  "STAT 230": [["MATH 137", "MATH 147", "MATH 127"]],
  "STAT 231": [["STAT 230", "STAT 240"]],
  "STAT 330": [["MATH 237", "MATH 247"], ["STAT 230", "STAT 240"]],
  "STAT 331": [["STAT 231", "STAT 241"], ["MATH 235", "MATH 245"]],
  "STAT 332": [["STAT 331"]],
  "STAT 333": [["STAT 230", "STAT 240"]],
  "STAT 340": [["STAT 231", "STAT 241"]],
  "STAT 341": [["STAT 231", "STAT 241"]],
  "STAT 440": [["STAT 330"], ["STAT 331"]],
  "STAT 441": [["STAT 330"], ["STAT 331"]],
  "STAT 442": [["STAT 331"]],
  "STAT 444": [["STAT 330"], ["STAT 331"]],
  "CO 250": [["MATH 136", "MATH 146", "MATH 106"]],
  "CO 367": [["CO 250", "CO 255"], ["MATH 237", "MATH 247"]],
  "CO 466": [["CO 367", "CO 255"]],
  "AMATH 242": [["MATH 235", "MATH 245"], ["CS 136", "CS 146", "CS 116"]],
  "CS 475": [["AMATH 242", "CS 371"], ["MATH 235", "MATH 245"]],
};
