'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { execFile } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const ROOT = __dirname;
const VIDEO_DIR = path.join(ROOT, 'videos');
const VIDEO_DATA_DIR = path.join(VIDEO_DIR, 'data');
const CONFIG_PATH = path.join(ROOT, 'data.json');
const POLL_INTERVAL_MS = 1500;
const REQUEST_TIMEOUT_MS = 15000;

function sanitizeChannelName(name) {
  const safe = path.basename(String(name || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safe || safe === '.' || safe === '..') {
    throw new Error(`Invalid channel name: ${name}`);
  }
  return safe;
}

function formatDate(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hour = String(d.getHours()).padStart(2, '0');
  const minute = String(d.getMinutes()).padStart(2, '0');
  return `${year}${month}${day}${hour}${minute}`;
}

function pad(value, size) {
  return String(value).padEnd(size, ' ');
}

function writeStatusLine(line) {
  if (process.stdout.isTTY) {
    readline.cursorTo(process.stdout, 0);
    readline.clearLine(process.stdout, 0);
    process.stdout.write(line);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

function showInfo(config) {
  const showLine = config
    .map((entry) => {
      const status = entry.allow ? entry.count : 'pause';
      return `${entry.name} : ${pad(status, 10)} | `;
    })
    .join('');
  writeStatusLine(showLine);
}

function extractSegmentLines(playlistText) {
  return playlistText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && line.includes('.ts'));
}

async function downloadSegment(url, destPath) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} downloading ${url}`);
  }

  const tempPath = `${destPath}.part`;
  try {
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(tempPath));
    await fsp.rename(tempPath, destPath);
  } catch (err) {
    await fsp.unlink(tempPath).catch(() => {});
    throw err;
  }
}

async function concatenateSegments(segmentFiles, mergedPath) {
  async function* generateChunks() {
    for (const filePath of segmentFiles) {
      for await (const chunk of fs.createReadStream(filePath)) {
        yield chunk;
      }
    }
  }

  try {
    await pipeline(generateChunks(), fs.createWriteStream(mergedPath));
  } catch (err) {
    await fsp.unlink(mergedPath).catch(() => {});
    throw err;
  }
}

async function processFile(element) {
  const channelName = sanitizeChannelName(element.name);
  const folder = path.join(VIDEO_DATA_DIR, channelName);
  const mergedPath = path.join(folder, 'file_video.ts');

  try {
    await fsp.mkdir(VIDEO_DIR, { recursive: true });
    const entries = await fsp.readdir(folder);
    const segmentFiles = entries
      .filter((file) => file.endsWith('.ts') && file !== 'file_video.ts')
      .sort()
      .map((file) => path.join(folder, file));

    if (segmentFiles.length === 0) {
      return;
    }

    await concatenateSegments(segmentFiles, mergedPath);

    const outputName = `${formatDate()}_${channelName}.mp4`;
    const outputPath = path.join(VIDEO_DIR, outputName);

    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      mergedPath,
      '-acodec',
      'copy',
      '-vcodec',
      'copy',
      outputPath,
    ]);

    const tsToDelete = [...segmentFiles, mergedPath];
    await Promise.all(tsToDelete.map((file) => fsp.unlink(file).catch(() => {})));
    element.count = 0;
  } catch (err) {
    console.error(`\nFailed to process ${element.name}: ${err.message}`);
  } finally {
    element.allow = true;
  }
}

async function processPlaylist(data, element, inFlight) {
  const channelName = sanitizeChannelName(element.name);
  const proFolder = path.join(VIDEO_DATA_DIR, channelName);
  await fsp.mkdir(proFolder, { recursive: true });

  const lines = extractSegmentLines(data);
  for (const line of lines) {
    element.line = line;

    const segmentUrl = new URL(line, element.baseUrl).toString();
    const segmentFileName = path.basename(new URL(segmentUrl).pathname);
    if (!segmentFileName || !segmentFileName.endsWith('.ts')) {
      continue;
    }

    const fileDest = path.join(proFolder, segmentFileName);
    if (inFlight.has(fileDest) || fs.existsSync(fileDest)) {
      continue;
    }

    inFlight.add(fileDest);
    element.count += 1;

    downloadSegment(segmentUrl, fileDest)
      .catch((err) => {
        element.count = Math.max(0, element.count - 1);
        console.error(`\nDownload error (${segmentFileName}): ${err.message}`);
      })
      .finally(() => {
        inFlight.delete(fileDest);
      });
  }
}

function start() {
  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

  config.forEach((element) => {
    const inFlight = new Set();
    let polling = false;

    setInterval(async () => {
      if (element.allow && element.count >= element.maxTotalToJoin) {
        if (inFlight.size === 0) {
          element.allow = false;
          showInfo(config);
          await processFile(element);
          showInfo(config);
        }
        return;
      }

      if (element.allow && !polling) {
        polling = true;
        try {
          const playlistUrl = new URL('v.m3u8', element.baseUrl).toString();
          const response = await fetch(playlistUrl, {
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} fetching ${playlistUrl}`);
          }
          const data = await response.text();
          await processPlaylist(data, element, inFlight);
        } catch (err) {
          console.error(`\nPlaylist error (${element.name}): ${err.message}`);
        } finally {
          polling = false;
        }
      }

      showInfo(config);
    }, POLL_INTERVAL_MS);
  });
}

if (require.main === module) {
  start();
}

module.exports = {
  sanitizeChannelName,
  formatDate,
  pad,
  extractSegmentLines,
  downloadSegment,
  concatenateSegments,
  processPlaylist,
  processFile,
  start,
};
