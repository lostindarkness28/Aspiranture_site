let currentUser = null;
let appState = null;

async function askServer(url, method = 'GET', dataToSend = null) {
  const settings = { method: method };

  if (dataToSend !== null) {
    settings.headers = { 'Content-Type': 'application/json' };
    settings.body = JSON.stringify(dataToSend);
  }

  const response = await fetch(url, settings);
  return await response.json();
}

function showMessage(boxId, text, isError = false) {
  const box = document.getElementById(boxId);
  box.textContent = text;
  box.classList.remove('hidden', 'ok', 'err');

  if (isError) {
    box.classList.add('err');
  } else {
    box.classList.add('ok');
  }
}

function hideMessage(boxId) {
  document.getElementById(boxId).classList.add('hidden');
}

function switchTab(tabName) {
  const allTabs = document.querySelectorAll('.tab');
  for (let i = 0; i < allTabs.length; i++) {
    const isThisTab = (allTabs[i].dataset.tab === tabName);
    allTabs[i].setAttribute('aria-selected', isThisTab);
  }

  const allPanels = document.querySelectorAll('.panel');
  for (let i = 0; i < allPanels.length; i++) {
    const isThisPanel = (allPanels[i].id === 'panel-' + tabName);
    allPanels[i].classList.toggle('active', isThisPanel);
  }
}

document.querySelectorAll('.tab').forEach(tab => {
  tab.onclick = () => switchTab(tab.dataset.tab);
});

function recalcFromCredits() {
  const credits = parseFloat(document.getElementById('discCredits').value);
  if (credits > 0) {
    document.getElementById('discHours').value = Math.round(credits * 30);
  } else {
    document.getElementById('discHours').value = 0;
  }
}

function recalcFromHours() {
  const hours = parseFloat(document.getElementById('discHours').value);
  if (hours > 0) {
    document.getElementById('discCredits').value = +(hours / 30).toFixed(1);
  } else {
    document.getElementById('discCredits').value = 0;
  }
}

document.getElementById('loginInput').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
document.getElementById('passwordInput').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };

async function doLogin() {
  const errorBox = document.getElementById('loginError');
  errorBox.classList.add('hidden');

  const login = document.getElementById('loginInput').value.trim();
  const password = document.getElementById('passwordInput').value.trim();

  if (!login || !password) {
    errorBox.textContent = 'Заповніть корпоративний логін та пароль.';
    errorBox.classList.remove('hidden');
    return;
  }

  if (!/^[a-zA-Z0-9._-]+@kpi\.ua$/i.test(login)) {
    errorBox.textContent = 'Дозволена тільки корпоративна пошта у форматі name@kpi.ua';
    errorBox.classList.remove('hidden');
    return;
  }

  try {
    const answer = await askServer('/api/login', 'POST', { login, password });

    if (!answer.ok) {
      errorBox.textContent = answer.error || 'Невірний логін або пароль.';
      errorBox.classList.remove('hidden');
      return;
    }

    currentUser = answer.user;
    document.getElementById('loginCard').classList.add('hidden');
    document.getElementById('workspace').classList.remove('hidden');

    document.getElementById('currentUserName').textContent = currentUser.full_name;
    document.getElementById('currentUserEmail').textContent = currentUser.login;
    document.getElementById('currentUserRole').textContent = currentUser.role;

    await loadState();

  } catch (err) {
    errorBox.textContent = 'Немає з’єднання із сервером. Перевірте, чи запущений server.py';
    errorBox.classList.remove('hidden');
  }
}

function doLogout() {
  currentUser = null;
  document.getElementById('workspace').classList.add('hidden');
  document.getElementById('loginCard').classList.remove('hidden');
}

async function loadState() {
  appState = await askServer('/api/state');
  drawInterface();
}

function drawInterface() {
  const program = appState.program;
  const disciplines = appState.disciplines;
  const isApproved = (program.status === 'Approved');

  const nextNumber = disciplines.length + 1;
  document.getElementById('nextSectionBadge').textContent = `Підрозділ 2.${nextNumber}`;
  document.getElementById('nextSectionPrefix').textContent = `2.${nextNumber}.`;

  const statusBadge = document.getElementById('programStatusBadge');
  if (isApproved) {
    statusBadge.textContent = 'Затверджено (Approved)';
    statusBadge.className = 'badge badge-approved';
  } else {
    statusBadge.textContent = 'Чернетка (Draft)';
    statusBadge.className = 'badge badge-draft';
  }

  const canApprove = (currentUser.role === 'Гарант' || currentUser.role === 'Завідувач');
  document.getElementById('btnApprove').disabled = isApproved || !canApprove;
  document.getElementById('btnReopen').disabled = !isApproved || !canApprove;
  document.getElementById('btnExportWord').disabled = !isApproved;
  document.getElementById('btnExportPdf').disabled = !isApproved;

  const fieldsToLock = [
    'specialtySelect', 'academicYear', 'programGoal', 'programDevelopers', 'programGuarantor', 'btnSaveGeneral',
    'discTitle', 'discCredits', 'discHours', 'discQuestions', 'discLiterature', 'btnAddDiscipline'
  ];
  for (let i = 0; i < fieldsToLock.length; i++) {
    document.getElementById(fieldsToLock[i]).disabled = isApproved;
  }

  const selectBox = document.getElementById('specialtySelect');
  let optionsHtml = '';
  for (let i = 0; i < appState.specialties.length; i++) {
    const spec = appState.specialties[i];
    let selectedAttr = '';
    if (spec.specialty_id === program.specialty_id) {
      selectedAttr = 'selected';
    }
    optionsHtml += `<option value="${spec.specialty_id}" ${selectedAttr}>${spec.code} — ${spec.name}</option>`;
  }
  selectBox.innerHTML = optionsHtml;

  document.getElementById('academicYear').value = program.academic_year;
  document.getElementById('programGoal').value = program.goal;
  document.getElementById('programDevelopers').value = program.developers || '';
  document.getElementById('programGuarantor').value = program.guarantor_name || '';

  document.getElementById('discCount').textContent = disciplines.length;
  const listBox = document.getElementById('disciplinesList');

  if (disciplines.length === 0) {
    listBox.innerHTML = '<div class="empty">Розділів ще немає. Додайте перший на вкладці «Новий розділ».</div>';
  } else {
    let cardsHtml = '';
    for (let i = 0; i < disciplines.length; i++) {
      const disc = disciplines[i];
      const questionsArray = (disc.questions || '').split('\n').filter(line => line.trim() !== '');

      let numberedQuestions = '';
      for (let q = 0; q < questionsArray.length; q++) {
        numberedQuestions += `${q + 1}. ${questionsArray[q].trim()}\n`;
      }

      let disabledAttr = '';
      if (isApproved) {
        disabledAttr = 'disabled';
      }

      cardsHtml += `
        <div class="disc-item">
          <div class="disc-header">
            <div>
              <strong>2.${i + 1}. ${disc.title}</strong><br>
              <span class="disc-meta">${disc.credits_ects} кредитів ECTS • ${disc.total_hours} год.</span>
            </div>
            <button class="btn btn-danger-sm" ${disabledAttr} onclick="deleteDiscipline(${disc.discipline_id})">
              Видалити
            </button>
          </div>
          <div class="disc-questions-preview">${numberedQuestions}</div>
        </div>`;
    }
    listBox.innerHTML = cardsHtml;
  }

  drawDocumentPreview();
}

function createSampleTicket(disciplines) {
  const ticket = [];
  const allPools = [];

  for (let i = 0; i < disciplines.length; i++) {
    const questions = (disciplines[i].questions || '').split('\n').filter(line => line.trim() !== '');
    if (questions.length > 0) allPools.push(questions);
  }

  let questionIndex = 0;
  while (ticket.length < 3 && allPools.length > 0) {
    let foundAny = false;
    for (let p = 0; p < allPools.length; p++) {
      if (questionIndex < allPools[p].length && ticket.length < 3) {
        ticket.push(allPools[p][questionIndex].trim());
        foundAny = true;
      }
    }
    if (!foundAny) break;
    questionIndex++;
  }

  while (ticket.length < 3) {
    ticket.push('Теоретичні та практичні засади інженерії програмного забезпечення (додайте питання у розділи).');
  }
  return ticket;
}

function drawDocumentPreview() {
  const program = appState.program;
  const disciplines = appState.disciplines;
  const allBooks = [];
  let sectionsHtml = '';

  for (let i = 0; i < disciplines.length; i++) {
    const disc = disciplines[i];
    const questions = (disc.questions || '').split('\n').filter(line => line.trim() !== '');
    const books = (disc.literature || '').split('\n').filter(line => line.trim() !== '');

    for (let b = 0; b < books.length; b++) {
      const cleanBook = books[b].trim();
      if (!allBooks.includes(cleanBook)) {
        allBooks.push(cleanBook);
      }
    }

    let questionsHtml = '<p>Питання не вказані.</p>';
    if (questions.length > 0) {
      questionsHtml = '';
      for (let q = 0; q < questions.length; q++) {
        questionsHtml += `<p style="margin:2pt 0;">${q + 1}. ${questions[q].trim()}</p>`;
      }
    }

    sectionsHtml += `<h4>2.${i + 1}. ${disc.title}</h4>` + questionsHtml;
  }

  let literatureHtml = '<p>1. Рекомендована фахова література кафедри.</p>';
  if (allBooks.length > 0) {
    literatureHtml = '';
    for (let b = 0; b < allBooks.length; b++) {
      literatureHtml += `<p style="margin:2pt 0;">${b + 1}. ${allBooks[b]}</p>`;
    }
  }

  const ticket = createSampleTicket(disciplines);
  const guarantor = program.guarantor_name || 'Євгенія СУЛЕМА';

  document.getElementById('printPreview').innerHTML = `
    <p style="text-align:center;"><b>МІНІСТЕРСТВО ОСВІТИ І НАУКИ УКРАЇНИ<br>
    НАЦІОНАЛЬНИЙ ТЕХНІЧНИЙ УНІВЕРСИТЕТ УКРАЇНИ<br>
    «КИЇВСЬКИЙ ПОЛІТЕХНІЧНИЙ ІНСТИТУТ ІМЕНІ ІГОРЯ СІКОРСЬКОГО»</b></p>
    <p style="text-align:right;"><b>ЗАТВЕРДЖУЮ</b><br>Голова Приймальної комісії,<br>Ректор _____________ Анатолій МЕЛЬНИЧЕНКО</p>
    <h3 style="text-align:center;">ПРОГРАМА ВСТУПНОГО ІСПИТУ ЗІ СПЕЦІАЛЬНОСТІ<br>
    ${program.specialty_code} «${program.specialty_name}» (${program.academic_year} н.р.)</h3>
    <hr>
    <h4>1. ЗАГАЛЬНІ ВІДОМОСТІ</h4>
    <p>${program.goal}</p>
    <h4>2. ТЕМИ, ЯКІ ВИНОСЯТЬСЯ НА ВСТУПНЕ ВИПРОБУВАННЯ</h4>
    ${sectionsHtml || '<p>Підрозділи відсутні.</p>'}
    <h4>3. НАВЧАЛЬНО-МЕТОДИЧНІ МАТЕРІАЛИ</h4>
    ${literatureHtml}
    <h4>4. РЕЙТИНГОВА СИСТЕМА ОЦІНЮВАННЯ</h4>
    <table>
      <tr><th>Питання білета</th><th>Макс. бал</th><th>Критерії оцінювання</th></tr>
      <tr><td>Питання 1</td><td>30 балів</td><td>Повна теоретична відповідь — 27–30 балів</td></tr>
      <tr><td>Питання 2</td><td>30 балів</td><td>Повна відповідь з прикладами — 27–30 балів</td></tr>
      <tr><td>Питання 3</td><td>40 балів</td><td>Комплексне розв'язання задачі — 36–40 балів</td></tr>
      <tr><td><b>Разом</b></td><td><b>100 балів</b></td><td>Мінімальний прохідний бал — 60 (шкала 100–200)</td></tr>
    </table>
    <h4>5. Приклад екзаменаційного білету</h4>
    <table>
      <tr><td>
        <p style="text-align:center; margin:2pt 0;">Національний технічний університет України<br>
        «Київський політехнічний інститут імені Ігоря Сікорського»<br>
        Освітній ступінь доктор філософії<br>
        Спеціальність ${program.specialty_code} ${program.specialty_name}</p>
        <p style="text-align:center; margin:6pt 0;"><b>ЕКЗАМЕНАЦІЙНИЙ БІЛЕТ № ____</b></p>
        <p style="margin:4pt 0;">1. ${ticket[0]}</p>
        <p style="margin:4pt 0;">2. ${ticket[1]}</p>
        <p style="margin:4pt 0;">3. ${ticket[2]}</p>
        <p style="margin:8pt 0 2pt 0;">Затверджено:<br>
        Гарант освітньої програми _____________ ${guarantor}</p>
      </td></tr>
    </table>
    <p style="margin-top:12pt;"><b>Розробники програми:</b> ${program.developers || '—'}</p>
    <p><b>Гарант освітньої програми:</b> ${guarantor}</p>
  `;
}

async function saveGeneral() {
  hideMessage('generalFeedback');

  const data = {
    specialty_id: document.getElementById('specialtySelect').value,
    academic_year: document.getElementById('academicYear').value,
    goal: document.getElementById('programGoal').value,
    developers: document.getElementById('programDevelopers').value,
    guarantor_name: document.getElementById('programGuarantor').value
  };

  const answer = await askServer('/api/program', 'POST', data);
  if (!answer.ok) {
    showMessage('generalFeedback', answer.error, true);
    return;
  }

  showMessage('generalFeedback', 'Паспорт програми збережено.');
  await loadState();
}

async function addDiscipline() {
  hideMessage('addFeedback');

  const data = {
    title: document.getElementById('discTitle').value,
    credits_ects: document.getElementById('discCredits').value,
    questions: document.getElementById('discQuestions').value,
    literature: document.getElementById('discLiterature').value
  };

  const answer = await askServer('/api/disciplines', 'POST', data);
  if (!answer.ok) {
    showMessage('addFeedback', answer.error, true);
    return;
  }

  clearForm(true);
  await loadState();
  switchTab('list');
  showMessage('listFeedback', 'Новий підрозділ додано до структури програми.');
}

function clearForm(withoutConfirm = false) {
  if (!withoutConfirm && !confirm('Очистити поля форми?')) return;

  document.getElementById('discTitle').value = '';
  document.getElementById('discCredits').value = '5';
  document.getElementById('discHours').value = '150';
  document.getElementById('discQuestions').value = '';
  document.getElementById('discLiterature').value = '';
  hideMessage('addFeedback');
}

async function deleteDiscipline(disciplineId) {
  hideMessage('listFeedback');

  const answer = await askServer(`/api/disciplines/${disciplineId}`, 'DELETE');
  if (!answer.ok) {
    showMessage('listFeedback', answer.error, true);
    return;
  }

  showMessage('listFeedback', 'Підрозділ видалено.');
  await loadState();
}

async function changeStatus(newStatus) {
  hideMessage('statusFeedback');

  const answer = await askServer('/api/status', 'POST', {
    status: newStatus,
    role: currentUser.role
  });

  if (!answer.ok) {
    showMessage('statusFeedback', answer.error, true);
    return;
  }

  let text = '';
  if (newStatus === 'Approved') {
    text = 'Програму затверджено (Approved). Редагування заблоковано, експорт у Word та PDF доступний.';
  } else {
    text = 'Програму повернуто в чернетку (Draft). Редагування знову відкрито.';
  }

  showMessage('statusFeedback', text);
  await loadState();
}

function exportWord() {
  window.location.href = '/api/export/word';
}

function exportPdf() {
  window.print();
}