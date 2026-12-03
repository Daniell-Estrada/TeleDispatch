const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { remote } = require('webdriverio');

const UDID = process.env.TELEGRAM_E2E_DEVICE;
if (!UDID) {
  console.error('Define TELEGRAM_E2E_DEVICE con el serial del dispositivo (adb devices).');
  process.exit(1);
}
const APP_PACKAGE = 'org.telegram.messenger';
const EVIDENCE_DIR = path.join(
  __dirname,
  '.omo',
  'evidence',
  'ulw',
  'session-1795225256669',
  'goal-1795225256669',
  'a5',
);
const SAVED_MESSAGES = 'Mensajes guardados';
const SEARCH_PLACEHOLDER = 'Buscar chats';
const MESSAGE_PLACEHOLDER = 'Mensaje';
const SEND_LABELS = ['Enviar', 'Send'];
const RUN_ID = Date.now();
const TEST_MESSAGE = `E2E Telegram check ${RUN_ID}`;

const evidence = {
  device: UDID,
  app: APP_PACKAGE,
  startedAt: new Date().toISOString(),
  testMessage: TEST_MESSAGE,
  steps: [],
  screenshots: [],
  logcat: null,
  exitCode: 1,
  testPassed: false,
  errorMessage: null,
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function screenshot(driver, name) {
  try {
    const data = driver.takeScreenshot();
    return data.then((base64) => {
      const file = path.join(EVIDENCE_DIR, `${name}.png`);
      fs.writeFileSync(file, base64, 'base64');
      evidence.screenshots.push(file);
      return file;
    });
  } catch (error) {
    evidence.steps.push({ step: `screenshot:${name}`, status: 'failed', error: error.message });
    return Promise.resolve(null);
  }
}

function logcat() {
  try {
    const output = execSync(`adb -s ${UDID} logcat -d -t 300`, { encoding: 'utf8' });
    const file = path.join(EVIDENCE_DIR, 'logcat.txt');
    fs.writeFileSync(file, output);
    evidence.logcat = file;
    return file;
  } catch (error) {
    evidence.steps.push({ step: 'logcat', status: 'failed', error: error.message });
    return null;
  }
}

async function displayed(element) {
  return element.isDisplayed().catch(() => false);
}

async function firstDisplayed(driver, selector) {
  const elements = await driver.$$(selector);
  for (const element of elements) {
    if (await displayed(element)) return element;
  }
  return null;
}

async function openSavedMessages(driver) {
  const header = await firstDisplayed(driver, `//android.widget.TextView[@text="${SAVED_MESSAGES}"]`);
  const input = await firstDisplayed(driver, '//android.widget.EditText');
  if (header && input) {
    evidence.steps.push({ step: 'open_saved_messages', status: 'passed', detail: 'already open' });
    return input;
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const search = await firstDisplayed(
      driver,
      `//android.widget.EditText[@content-desc="${SEARCH_PLACEHOLDER}"]`,
    );
    if (search) {
      await search.click();
      await search.clearValue();
      await search.setValue(SAVED_MESSAGES);
      await driver.pause(2500);
      const result = await firstDisplayed(
        driver,
        `//android.view.ViewGroup[@text="${SAVED_MESSAGES}"]`,
      );
      if (!result) throw new Error('No se encontró el chat Mensajes guardados en la búsqueda');
      await result.click();
      await driver.pause(2500);
      const opened = await firstDisplayed(driver, '//android.widget.EditText');
      if (opened) {
        evidence.steps.push({ step: 'open_saved_messages', status: 'passed', detail: 'opened from search' });
        return opened;
      }
    }
    await driver.back();
    await driver.pause(1200);
  }

  throw new Error('No se pudo abrir Mensajes guardados');
}

async function findSendButton(driver) {
  for (const label of SEND_LABELS) {
    const button = await firstDisplayed(driver, `//*[@content-desc="${label}"]`);
    if (button) return button;
  }
  return null;
}

async function tapSend(driver, button) {
  const location = await button.getLocation();
  const size = await button.getSize();
  const x = Math.round(location.x + size.width * 0.85);
  const y = Math.round(location.y + size.height / 2);
  try {
    await driver.execute('mobile: clickGesture', { x, y });
  } catch (error) {
    await driver
      .action('pointer', { parameters: { pointerType: 'touch' } })
      .move({ x, y })
      .down()
      .up()
      .perform();
  }
  return { x, y };
}

async function findSentMessage(driver, message) {
  const elements = await driver.$$(`//*[contains(@text, "${message}")]`);
  for (const element of elements) {
    const className = await element.getAttribute('class').catch(() => '');
    if (className === 'android.widget.EditText') continue;
    if (await displayed(element)) return element;
  }
  return null;
}

async function run() {
  ensureDir(EVIDENCE_DIR);
  let driver = null;
  try {
    driver = await remote({
      hostname: 'localhost',
      port: 4723,
      logLevel: 'error',
      capabilities: {
        'appium:platformName': 'Android',
        'appium:automationName': 'UiAutomator2',
        'appium:udid': UDID,
        'appium:deviceName': UDID,
        'appium:noReset': true,
        'appium:newCommandTimeout': 120,
        'appium:autoLaunch': false,
      },
      connectionRetryTimeout: 120000,
      connectionRetryCount: 1,
    });
    evidence.sessionId = driver.sessionId;
    evidence.steps.push({ step: 'appium_session', status: 'passed', sessionId: driver.sessionId });

    await driver.activateApp(APP_PACKAGE);
    await driver.pause(2500);
    evidence.activity = await driver.getCurrentActivity().catch(() => null);
    await screenshot(driver, '01-app-loaded');
    evidence.steps.push({ step: 'activate_app', status: 'passed', activity: evidence.activity });

    const input = await openSavedMessages(driver);
    await screenshot(driver, '02-saved-messages');

    await input.clearValue().catch(() => undefined);
    await input.setValue(TEST_MESSAGE);
    await driver.pause(1000);
    try {
      await driver.hideKeyboard();
    } catch (error) {
      evidence.steps.push({ step: 'hide_keyboard', status: 'warning', error: error.message });
    }
    await driver.pause(1000);
    await screenshot(driver, '03-message-typed');
    evidence.steps.push({ step: 'type_message', status: 'passed', message: TEST_MESSAGE });

    const send = await findSendButton(driver);
    if (!send) throw new Error('No se encontró el botón Enviar');
    const point = await tapSend(driver, send);
    await driver.pause(3000);
    await screenshot(driver, '04-message-sent');
    evidence.steps.push({ step: 'send_message', status: 'passed', tap: point });

    const sent = await findSentMessage(driver, TEST_MESSAGE);
    if (!sent) throw new Error('El mensaje enviado no aparece en el chat');

    const currentInput = await firstDisplayed(driver, '//android.widget.EditText');
    const inputText = currentInput ? await currentInput.getAttribute('text').catch(() => '') : '';
    if (inputText === TEST_MESSAGE) throw new Error('El campo de mensaje no se vació tras enviar');

    evidence.steps.push({
      step: 'verify_sent_message',
      status: 'passed',
      detail: 'message text visible in chat and input cleared',
      label: await sent.getAttribute('text').catch(() => ''),
    });
    evidence.testPassed = true;
    evidence.exitCode = 0;
  } catch (error) {
    evidence.errorMessage = error.message;
    evidence.steps.push({ step: 'error', status: 'failed', error: error.message });
    if (driver) await screenshot(driver, 'FAILURE');
    logcat();
  } finally {
    evidence.finishedAt = new Date().toISOString();
    if (driver) {
      try {
        await driver.deleteSession();
      } catch (error) {
        evidence.steps.push({ step: 'close_session', status: 'failed', error: error.message });
      }
    }
    if (!evidence.logcat) logcat();
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, 'task-5-adb-telegram-e2e.json'),
      JSON.stringify(evidence, null, 2),
    );
    console.log(`Evidence: ${path.join(EVIDENCE_DIR, 'task-5-adb-telegram-e2e.json')}`);
    console.log(`Test passed: ${evidence.testPassed}`);
    process.exit(evidence.testPassed ? 0 : 1);
  }
}

run();
