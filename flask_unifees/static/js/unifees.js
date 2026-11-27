/* Pure Vanilla JavaScript DOM helpers for UniFees (no external JS frameworks, no JSON) */

function fillDemoLogin(username) {
  var uInput = document.getElementById('login-username');
  var pInput = document.getElementById('login-password');
  if (uInput && pInput) {
    uInput.value = username;
    pInput.value = 'Warith@2026';
  }
}

function filterProgramsByCollege() {
  var colSelect = document.getElementById('reg-college');
  var progSelect = document.getElementById('reg-program');
  var studySelect = document.getElementById('reg-study-type');
  if (!colSelect || !progSelect) return;

  var selectedCol = colSelect.value;
  var firstVisible = null;
  for (var i = 0; i < progSelect.options.length; i++) {
    var opt = progSelect.options[i];
    var match = opt.getAttribute('data-college') === selectedCol;
    opt.style.display = match ? '' : 'none';
    if (match && !firstVisible) firstVisible = opt;
  }
  if (firstVisible && progSelect.selectedOptions[0] && progSelect.selectedOptions[0].style.display === 'none') {
    progSelect.value = firstVisible.value;
  }
  syncStudyAvailability();
}

function syncStudyAvailability() {
  var progSelect = document.getElementById('reg-program');
  var studySelect = document.getElementById('reg-study-type');
  var feeHint = document.getElementById('reg-tuition-hint');
  if (!progSelect || !studySelect) return;

  var opt = progSelect.selectedOptions[0];
  if (!opt) return;
  var avail = opt.getAttribute('data-study') || 'both';
  var mFee = Number(opt.getAttribute('data-morning-fee') || 0);
  var eFee = Number(opt.getAttribute('data-evening-fee') || 0);

  for (var i = 0; i < studySelect.options.length; i++) {
    var sOpt = studySelect.options[i];
    if (avail === 'morning' && sOpt.value === 'evening') {
      sOpt.disabled = true;
      studySelect.value = 'morning';
    } else if (avail === 'evening' && sOpt.value === 'morning') {
      sOpt.disabled = true;
      studySelect.value = 'evening';
    } else {
      sOpt.disabled = false;
    }
  }
  if (feeHint) {
    var chosenFee = studySelect.value === 'evening' ? eFee : mFee;
    feeHint.textContent = chosenFee.toLocaleString('en-US') + ' IQD (DEMO DATA)';
  }
}

function showFormStep(stepNumber) {
  var panels = document.querySelectorAll('.step-panel');
  var btns = document.querySelectorAll('.step-btn');
  for (var i = 0; i < panels.length; i++) {
    panels[i].classList.toggle('d-none', Number(panels[i].getAttribute('data-step')) !== stepNumber);
  }
  for (var j = 0; j < btns.length; j++) {
    var active = Number(btns[j].getAttribute('data-step')) === stepNumber;
    btns[j].classList.toggle('btn-uowa-navy', active);
    btns[j].classList.toggle('btn-outline-secondary', !active);
  }
  updateEligibilityPreview();
}

function updateEligibilityPreview() {
  var discSelect = document.getElementById('app-discount-id');
  var q1 = document.getElementById('app-q1');
  var q2 = document.getElementById('app-q2');
  var q3 = document.getElementById('app-q3');
  var estBox = document.getElementById('elig-estimate-box');
  var docsBox = document.getElementById('dynamic-docs-list');
  var qLabels = [
    document.getElementById('label-q1'),
    document.getElementById('label-q2'),
    document.getElementById('label-q3')
  ];
  if (!discSelect) return;

  var opt = discSelect.selectedOptions[0];
  if (!opt) return;
  var pct = Number(opt.getAttribute('data-percent') || 0);
  var cap = Number(opt.getAttribute('data-cap') || 0);
  var tuition = Number(discSelect.getAttribute('data-base-tuition') || 0);
  var docsRaw = opt.getAttribute('data-docs') || '';
  var qsRaw = opt.getAttribute('data-questions') || '';

  if (docsBox && docsRaw) {
    var docItems = docsRaw.split('|');
    docsBox.innerHTML = '';
    for (var i = 0; i < docItems.length; i++) {
      var li = document.createElement('li');
      li.textContent = docItems[i].trim();
      docsBox.appendChild(li);
    }
  }
  if (qsRaw) {
    var qs = qsRaw.split('|');
    for (var k = 0; k < qLabels.length; k++) {
      if (qLabels[k] && qs[k]) qLabels[k].textContent = qs[k].trim();
    }
  }

  var rawEst = Math.round(tuition * (pct / 100));
  var est = Math.min(rawEst, cap);
  var readyCount = (q1 && q1.checked ? 1 : 0) + (q2 && q2.checked ? 1 : 0) + (q3 && q3.checked ? 1 : 0);
  if (estBox) {
    estBox.textContent =
      'التقدير الأولي المحتمل: ' +
      est.toLocaleString('en-US') +
      ' د.ع (' + pct + '% بحد أقصى ' + cap.toLocaleString('en-US') + ' د.ع) — استيفاء الأسئلة: ' +
      readyCount + '/3. (إرشاد أولي وليس موافقة رسمية)';
  }
}

function toggleChatbotPanel() {
  var panel = document.getElementById('chatbot-panel');
  if (panel) panel.classList.toggle('d-none');
}

document.addEventListener('DOMContentLoaded', function () {
  filterProgramsByCollege();
  updateEligibilityPreview();
});
