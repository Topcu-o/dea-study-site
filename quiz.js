"use strict";

const view = document.querySelector("#view");
const notice = document.querySelector("#notice");
let entries = [];
let exam;
let state;
let routeRequest = 0;

function el(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(text, onClick, primary = false) {
  const item = el("button", text, primary ? "primary" : "");
  item.type = "button";
  item.addEventListener("click", onClick);
  return item;
}

function message(text, isError = false) {
  notice.textContent = text;
  notice.classList.toggle("error", isError);
  notice.hidden = !text;
}

function setView(...items) {
  message("");
  view.replaceChildren(...items);
  const title = view.querySelector("h1");
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function key(entry) {
  return `dea-study:v1:${entry.exam_id}:v${entry.version}`;
}

function saved(entry) {
  try {
    return JSON.parse(localStorage.getItem(key(entry)));
  } catch {
    return null;
  }
}

function save() {
  try {
    localStorage.setItem(key(exam), JSON.stringify(state));
    return true;
  } catch {
    message("This browser could not save progress. Keep this page open and export your results after submitting.", true);
    return false;
  }
}

async function fetchJSON(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function examList() {
  const groups = new Map([
    ["morning", "Morning review"], ["new", "New material"], ["evening", "Evening review"],
    ["previous", "Previous exams"], ["practice", "Practice exams"],
  ]);
  const sections = new Map([...groups].map(([key, label]) => {
    const section = el("section");
    section.append(el("h2", label));
    return [key, section];
  }));
  const latest = new Map();
  for (const entry of entries) latest.set(entry.exam_id, Math.max(entry.version, latest.get(entry.exam_id) ?? 0));
  for (const entry of [...entries].reverse()) {
    const local = exam?.exam_id === entry.exam_id && exam.version === entry.version ? state : saved(entry);
    const submitted = Boolean(local?.result);
    const imported = entry.completed === true;
    const shared = Boolean(entry.review);
    const superseded = entry.version !== latest.get(entry.exam_id);
    const status = shared ? "Completed" : submitted ? "Completed on this device" : imported ? "Result imported" :
      superseded ? "Older version" : local ? "In progress on this device" : "Available";
    const group = shared || submitted || imported || superseded ? "previous" :
      entry.type === "cumulative" ? "morning" : entry.type;
    const card = el("article", undefined, "card");
    card.append(
      el("h3", entry.title),
      el("p", `${entry.scheduled_date} · ${entry.question_count} questions · About ${entry.duration_minutes} min`, "muted"),
      el("p", entry.topics.join(" · ")),
    );
    const actions = el("div", undefined, "actions");
    actions.append(el("small", status));
    if (shared || submitted || (!imported && (!superseded || local))) {
      const label = shared || submitted ? "View results" : local ? "Resume" : "Start";
      actions.append(button(label, () => {
        history.pushState({ studyExam: key(entry) }, "");
        renderRoute();
      }, true));
    }
    card.append(actions);
    sections.get(group).append(card);
  }
  const visible = [...sections.values()].filter(section => section.children.length > 1);
  return [
    el("p", "In-progress answers are saved in this browser. Published reviews appear on every device.", "muted"),
    ...(visible.length ? visible : [el("p", "No exams have been published yet.")]),
  ];
}

function dashboard(examListFailed = false) {
  const examContent = examListFailed
    ? [el("p", "Could not load the exam list. Refresh and try again.", "error")]
    : examList();
  const notes = document.querySelector("#study-notes");
  if (!notes) {
    setView(el("h1", "Practice exams"), ...examContent);
    return;
  }

  const tabList = el("div", undefined, "dashboard-tabs");
  tabList.setAttribute("role", "tablist");
  tabList.setAttribute("aria-label", "Study dashboard");
  const panels = [];
  const tabs = [
    ["practice-exams", "Practice exams", examContent],
    ["notes", "Study notes", [notes.content.cloneNode(true)]],
    ...Array.from(document.querySelectorAll("template[data-dashboard-tab]"), template => [
      template.id, template.dataset.dashboardTab, [template.content.cloneNode(true)],
    ]),
  ].map(([id, label, content], index) => {
    const tab = button(label, () => selectTab(index));
    tab.id = `${id}-tab`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `${id}-panel`);
    const panel = el("section");
    panel.id = `${id}-panel`;
    panel.tabIndex = 0;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    panel.append(...content);
    panels.push(panel);
    return tab;
  });

  function selectTab(selected) {
    tabs.forEach((tab, index) => {
      const active = selected === index;
      tab.tabIndex = active ? 0 : -1;
      tab.setAttribute("aria-selected", String(active));
      panels[index].hidden = !active;
    });
  }

  tabList.addEventListener("keydown", event => {
    const current = tabs.indexOf(event.target);
    if (current === -1) return;
    const next = {
      ArrowLeft: (current - 1 + tabs.length) % tabs.length,
      ArrowRight: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(next);
    tabs[next].focus();
  });
  tabList.append(...tabs);
  selectTab(0);
  setView(el("h1", "Study dashboard"), tabList, ...panels);
}

function blankAnswer() {
  return { selected: [], guessed: false, flagged: false };
}

function newState() {
  return {
    index: 0,
    answers: Object.fromEntries(exam.questions.map(question => [question.id, blankAnswer()])),
    comments: "",
  };
}

function returnToDashboard() {
  if (history.state?.studyExam) history.back();
  else dashboard();
}

async function renderRoute() {
  const request = ++routeRequest;
  const entry = entries.find(item => key(item) === history.state?.studyExam);
  if (!entry) {
    dashboard();
    return;
  }
  const back = button("Back to dashboard", returnToDashboard);
  setView(el("h1", entry.title), back, el("p", "Loading exam…", "muted"));
  try {
    const current = exam?.exam_id === entry.exam_id && exam.version === entry.version ? state : null;
    const fetched = await fetchJSON(entry.url);
    if (request !== routeRequest) return;
    if (fetched.schema_version !== 1 || fetched.exam_id !== entry.exam_id || fetched.version !== entry.version) {
      throw new Error("The exam does not match the dashboard.");
    }
    exam = fetched;
    state = current || saved(entry);
    if (entry.review) renderResults(entry.review, true);
    else if (state?.result) renderResults(state.result);
    else {
      state ??= newState();
      renderQuestion();
      save();
    }
  } catch {
    if (request !== routeRequest) return;
    setView(el("h1", entry.title), back);
    message("Could not open this exam. Refresh and try again.", true);
  }
}

function incomplete(question) {
  return state.answers[question.id].selected.length < question.required_selections;
}

function toggle(label, checked, onChange) {
  const field = el("label", undefined, "toggle");
  const input = el("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  field.append(input, document.createTextNode(label));
  return field;
}

function renderQuestion() {
  const question = exam.questions[state.index];
  const answer = state.answers[question.id];
  const title = el("h1", exam.title);
  const indicator = el("p", undefined, "muted");
  const progress = el("progress");
  progress.max = exam.questions.length;
  progress.setAttribute("aria-label", "Questions answered");
  function refreshProgress() {
    progress.value = exam.questions.filter(item => !incomplete(item)).length;
    indicator.textContent = `Question ${state.index + 1} of ${progress.max} · ${progress.value} answered`;
  }
  refreshProgress();
  const options = el("fieldset");
  options.append(el("legend", question.text));
  const multiple = question.selection === "multiple";
  options.append(el("p", multiple ? `Select ${question.required_selections} answers.` : "Select one answer.", "muted"));
  const controls = [];
  function refreshControls() {
    for (const [option, input, card] of controls) {
      input.checked = answer.selected.includes(option.id);
      card.classList.toggle("selected", input.checked);
    }
    refreshProgress();
  }
  for (const option of question.options) {
    const card = el("label", undefined, "choice card");
    const input = el("input");
    input.type = multiple ? "checkbox" : "radio";
    input.name = "answer";
    input.value = option.id;
    input.addEventListener("change", () => {
      if (multiple && input.checked && answer.selected.length === question.required_selections) {
        input.checked = false;
        message(`Deselect an answer before choosing another. Select ${question.required_selections} in total.`, true);
        return;
      }
      answer.selected = multiple
        ? input.checked ? [...answer.selected, option.id] : answer.selected.filter(id => id !== option.id)
        : [option.id];
      message("");
      refreshControls();
      save();
    });
    controls.push([option, input, card]);
    card.append(input, el("span", option.text));
    options.append(card);
  }
  refreshControls();
  const marks = el("div", undefined, "actions");
  marks.append(
    toggle("Guessed or uncertain", answer.guessed, checked => { answer.guessed = checked; save(); }),
    toggle("Flag for review", answer.flagged, checked => { answer.flagged = checked; save(); }),
  );
  const feedbackLabel = el("label", "Feedback on this question (optional)");
  const feedbackInput = el("textarea");
  feedbackInput.value = answer.feedback ?? "";
  feedbackInput.addEventListener("input", () => {
    if (feedbackInput.value) answer.feedback = feedbackInput.value;
    else delete answer.feedback;
    save();
  });
  feedbackLabel.append(feedbackInput);
  function go(index) {
    state.index = index;
    renderQuestion();
    save();
  }
  const navigation = el("div", undefined, "actions toolbar");
  const last = state.index === exam.questions.length - 1;
  const previous = button("Previous", () => go(state.index - 1));
  previous.disabled = state.index === 0;
  navigation.append(previous);
  if (!last) navigation.append(button("Review", renderSubmit));
  navigation.append(last ? button("Review & submit", renderSubmit, true) : button("Next", () => go(state.index + 1), true));
  setView(title, indicator, progress, options, marks, feedbackLabel, navigation);
}

function renderSubmit() {
  const missing = exam.questions.filter(incomplete);
  const list = el("ol", undefined, "review-links");
  exam.questions.forEach((question, index) => {
    const row = el("li");
    const answer = state.answers[question.id];
    const labels = [incomplete(question) ? "incomplete" : "answered"];
    if (answer.flagged) labels.push("flagged");
    if (answer.guessed) labels.push("uncertain");
    if (answer.feedback?.trim()) labels.push("feedback added");
    row.append(button(`Question ${index + 1} · ${labels.join(", ")}`, () => {
      state.index = index;
      renderQuestion();
      save();
    }));
    list.append(row);
  });
  const actions = el("div", undefined, "actions toolbar");
  actions.append(button("Back to exam", renderQuestion), button("Submit exam", () => {
    if (missing.length && !window.confirm(`Submit with ${missing.length} incomplete question(s)?`)) return;
    state.result = {
      schema_version: 1,
      exam_id: exam.exam_id,
      exam_version: exam.version,
      attempt_id: crypto.randomUUID ? crypto.randomUUID() :
        Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join(""),
      submitted_at: new Date().toISOString(),
      answers: state.answers,
      unanswered: missing.map(question => question.id),
      ...(state.comments ? { comments: state.comments } : {}),
    };
    renderResults(state.result);
    save();
  }, true));
  setView(
    el("h1", "Review & submit"),
    el("p", `${exam.questions.length - missing.length} of ${exam.questions.length} answered.`),
    list,
    ...(state.comments ? [el("h2", "Saved exam comments"), el("p", state.comments, "feedback-text")] : []),
    actions,
  );
}

function gradeQuestion(question, answer) {
  return answer.selected.length === question.correct_answers.length &&
    question.correct_answers.every(id => answer.selected.includes(id));
}

function reviewOption(option, selected) {
  const row = el("li", undefined, selected ? "review-option chosen" : "review-option");
  row.append(el("p", option.text, "review-option-text"));
  if (selected) row.append(el("span", "Your choice", "review-choice"));
  row.append(el("p", option.explanation, "review-reason"));
  return row;
}

function reviewAnswers(question, answer) {
  const correct = el("section", undefined, "review-correct");
  const others = el("section", undefined, "review-others");
  const correctOptions = el("ul", undefined, "review-options");
  const otherOptions = el("ul", undefined, "review-options");
  for (const option of question.options) {
    const list = question.correct_answers.includes(option.id) ? correctOptions : otherOptions;
    list.append(reviewOption(option, answer.selected.includes(option.id)));
  }
  correct.append(
    el("h4", question.correct_answers.length > 1 ? "Correct answers" : "Correct answer"),
    correctOptions,
    el("p", question.explanation, "review-explanation"),
  );
  others.append(el("h4", "Why the other options are wrong"), otherOptions);
  return [correct, others];
}

function resultExport(result) {
  const payload = JSON.stringify(result, null, 2);
  const details = el("details");
  details.append(el("summary", "Show result JSON"));
  const fallback = el("textarea");
  fallback.value = payload;
  fallback.readOnly = true;
  fallback.setAttribute("aria-label", "Result JSON");
  details.append(fallback);
  const actions = el("div", undefined, "actions");
  actions.append(button("Copy results", async () => {
    try {
      await navigator.clipboard.writeText(payload);
      message("Results copied.");
    } catch {
      details.open = true;
      fallback.focus();
      fallback.select();
      fallback.setSelectionRange(0, payload.length);
      message("Use your browser’s copy command to copy the selected result JSON.");
    }
  }, true));
  const download = el("a", "Download results JSON", "button");
  download.download = `${exam.exam_id}-${result.attempt_id}.json`;
  // A data URL avoids an object URL expiring while Safari handles a download.
  download.href = `data:application/json;charset=utf-8,${encodeURIComponent(payload)}`;
  actions.append(download);
  return [el("p", "Export your results for Codex to import.", "muted"), actions, details];
}

function renderResults(result, shared = false) {
  const grades = exam.questions.map(question => gradeQuestion(question, result.answers[question.id]));
  const correct = grades.filter(Boolean).length;
  const incompleteCount = result.unanswered.length;
  const guessed = exam.questions.filter(question => !result.unanswered.includes(question.id) && result.answers[question.id].guessed).length;
  const total = grades.length;
  const resultActions = shared
    ? state?.result ? [button("View this device’s results", () => renderResults(state.result))] : []
    : resultExport(result);
  const topicTable = el("table");
  const header = topicTable.createTHead().insertRow();
  header.append(el("th", "Topic"), el("th", "Correct"), el("th", "Guessed"));
  const body = topicTable.createTBody();
  for (const topic of exam.topics) {
    const indices = exam.questions.flatMap((question, index) => question.topic === topic ? [index] : []);
    if (!indices.length) continue;
    const count = indices.filter(index => grades[index]).length;
    const topicGuesses = indices.filter(index => {
      const id = exam.questions[index].id;
      return !result.unanswered.includes(id) && result.answers[id].guessed;
    }).length;
    body.insertRow().append(el("td", topic), el("td", `${count}/${indices.length}`), el("td", String(topicGuesses)));
  }
  const concepts = new Set();
  const answers = exam.questions.map((question, index) => {
    const answer = result.answers[question.id];
    const incompleteAnswer = result.unanswered.includes(question.id);
    const status = incompleteAnswer ? "Incomplete" : grades[index] ? "Correct" : "Incorrect";
    if (!grades[index] || answer.guessed || answer.flagged) concepts.add(`${question.topic} / ${question.subtopic}`);
    const card = el("article", undefined, "card");
    card.append(
      el("h3", `${index + 1}. ${status}${answer.guessed ? " · uncertain" : ""}${answer.flagged ? " · flagged" : ""}`),
      el("p", question.text, "review-question"),
      ...(answer.feedback?.trim() ? [el("h4", "Your feedback"), el("p", answer.feedback, "feedback-text")] : []),
      ...reviewAnswers(question, answer),
    );
    if (!answer.selected.length) card.append(el("p", "You left this question blank.", "muted"));
    for (const [index, url] of question.docs.entries()) {
      if (!url.startsWith("https://")) continue;
      const link = el("a", `Documentation ${index + 1}`);
      link.href = url;
      const line = el("p");
      line.append(link);
      card.append(line);
    }
    return card;
  });
  const conceptList = el("ul");
  for (const concept of concepts) conceptList.append(el("li", concept));
  setView(
    el("h1", exam.title),
    button("Back to dashboard", returnToDashboard),
    el("p", `${correct}/${total} · ${(100 * correct / total).toFixed(1)}%`, "score"),
    el("p", `${correct} correct · ${total - correct - incompleteCount} incorrect · ${incompleteCount} incomplete · ${guessed} guessed`),
    ...resultActions,
    ...(result.comments ? [el("h2", "Comments"), el("p", result.comments, "feedback-text")] : []),
    el("h2", "Performance by topic"), topicTable,
    ...(concepts.size ? [el("h2", "Concepts to review"), conceptList] : []),
    el("h2", "Answers and explanations"), ...answers,
  );
}

document.querySelector("#home").addEventListener("click", event => {
  if (!entries.length) return;
  event.preventDefault();
  returnToDashboard();
});

window.addEventListener("popstate", () => renderRoute());

fetchJSON("manifest.json", { cache: "no-cache" }).then(manifest => {
  if (manifest.schema_version !== 1) throw new Error("Unsupported manifest version");
  entries = manifest.exams;
  renderRoute();
}).catch(() => {
  dashboard(true);
});
