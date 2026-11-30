import { File, Paths, UploadType } from 'expo-file-system';
import { PDFDocument } from 'pdf-lib';
import { assertInternetAvailable } from './online';

const API_URL = 'https://api.cloudconvert.com/v2';
const JOB_TIMEOUT_MS = 120_000;

type OfficeFile = {
  name: string;
  uri: string;
  size: number;
  pages: number;
  cleanupWarning?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordValue(value: unknown, key: string) {
  return isRecord(value) ? value[key] : undefined;
}

function stringValue(value: unknown, field: string) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`CloudConvert returned an invalid ${field}.`);
  }
  return value;
}

function providerMessage(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(providerMessage).filter(Boolean).join('\n');
  if (isRecord(value)) {
    const message = value.message ?? value.code;
    return typeof message === 'string' ? message : '';
  }
  return '';
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function requestJob(path: string, apiKey: string, body?: unknown) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: controller.signal,
    });
    const text = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`CloudConvert returned an invalid response (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      const detail = providerMessage(recordValue(payload, 'message'))
        || providerMessage(recordValue(payload, 'errors'));
      throw new Error(detail || `CloudConvert request failed (HTTP ${response.status}).`);
    }
    const data = recordValue(payload, 'data');
    if (!isRecord(data)) throw new Error('CloudConvert returned an invalid job response.');
    return data;
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('CloudConvert did not respond in time. Check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function deleteJob(jobId: string, apiKey: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${API_URL}/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!response.ok && response.status !== 404) {
      const body = await response.text();
      throw new Error(body || `CloudConvert could not delete the job (HTTP ${response.status}).`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

function getTask(job: Record<string, unknown>, name: string) {
  if (!Array.isArray(job.tasks)) throw new Error('CloudConvert did not return its conversion tasks.');
  const task = job.tasks.find((candidate) => recordValue(candidate, 'name') === name);
  if (!isRecord(task)) throw new Error(`CloudConvert did not return the "${name}" task.`);
  return task;
}

function getUploadForm(job: Record<string, unknown>) {
  const form = recordValue(recordValue(getTask(job, 'upload-file'), 'result'), 'form');
  const url = stringValue(recordValue(form, 'url'), 'upload URL');
  const rawParameters = recordValue(form, 'parameters');
  if (!isRecord(rawParameters)) throw new Error('CloudConvert returned invalid upload parameters.');
  const parameters: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParameters)) {
    if (typeof value !== 'string') throw new Error('CloudConvert returned invalid upload parameters.');
    parameters[key] = value;
  }
  return { url, parameters };
}

function getExportUrl(job: Record<string, unknown>) {
  const files = recordValue(recordValue(getTask(job, 'export-file'), 'result'), 'files');
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('CloudConvert finished without returning a PDF file.');
  }
  const url = stringValue(recordValue(files[0], 'url'), 'PDF download URL');
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.endsWith('cloudconvert.com')) {
    throw new Error('CloudConvert returned an unexpected PDF download URL.');
  }
  return url;
}

async function waitForJob(jobId: string, apiKey: string) {
  const deadline = Date.now() + JOB_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const job = await requestJob(`/jobs/${encodeURIComponent(jobId)}`, apiKey);
    if (job.status === 'finished') return job;
    if (job.status === 'error') {
      const errorTask = Array.isArray(job.tasks)
        ? job.tasks.find((task) => recordValue(task, 'status') === 'error')
        : undefined;
      const detail = providerMessage(recordValue(errorTask, 'message'));
      throw new Error(detail || 'CloudConvert could not convert this document.');
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error('CloudConvert is taking too long. Check your library later before retrying.');
}

function mimeType(extension: string) {
  switch (extension) {
    case 'doc': return 'application/msword';
    case 'docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'ppt': return 'application/vnd.ms-powerpoint';
    case 'pptx': return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'xls': return 'application/vnd.ms-excel';
    case 'csv': return 'text/csv';
    default: throw new Error(`Unsupported file type: .${extension || 'unknown'}`);
  }
}

export async function convertOffice(uri: string, fileName: string, apiKey: string): Promise<OfficeFile> {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  const contentType = mimeType(extension);
  if (!apiKey.trim()) throw new Error('Add your CloudConvert API key in Settings before converting files.');
  await assertInternetAvailable();

  const input = new File(uri);
  if (!input.exists || input.size <= 0) throw new Error('The selected document is missing or empty.');

  let jobId: string | undefined;
  let converted: OfficeFile;
  try {
    const createdJob = await requestJob('/jobs', apiKey, {
      tasks: {
        'upload-file': { operation: 'import/upload', filename: fileName },
        'convert-file': {
          operation: 'convert',
          input: 'upload-file',
          input_format: extension,
          output_format: 'pdf',
          filename: `${fileName.replace(/\.[^.]+$/, '')}.pdf`,
        },
        'export-file': { operation: 'export/url', input: 'convert-file' },
      },
    });
    jobId = stringValue(createdJob.id, 'job ID');
    const form = getUploadForm(createdJob);
    const upload = await input.upload(form.url, {
      uploadType: UploadType.MULTIPART,
      fieldName: 'file',
      mimeType: contentType,
      parameters: form.parameters,
      sessionType: 'foreground',
    });
    if (upload.status < 200 || upload.status >= 300) {
      throw new Error(`CloudConvert file upload failed (HTTP ${upload.status}).`);
    }

    const finishedJob = await waitForJob(jobId, apiKey);
    const downloadUri = getExportUrl(finishedJob);
    const temporary = new File(Paths.cache, `scanvault-${Date.now()}.pdf`);
    try {
      const downloaded = await File.downloadFileAsync(downloadUri, temporary);
      if (!downloaded.exists || downloaded.size <= 0) {
        throw new Error('CloudConvert returned an empty PDF.');
      }
      const pdf = await PDFDocument.load(await downloaded.bytes());
      if (pdf.getPageCount() <= 0) throw new Error('CloudConvert returned a PDF with no pages.');
      const title = fileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '-') || 'converted';
      const output = new File(Paths.document, `${title}-${Date.now()}.pdf`);
      await downloaded.copy(output);
      if (!output.exists || output.size <= 0) throw new Error('The PDF could not be saved to the device.');
      converted = { name: `${title}.pdf`, uri: output.uri, size: output.size, pages: pdf.getPageCount() };
    } finally {
      if (temporary.exists) await temporary.delete();
    }
  } catch (error: unknown) {
    if (jobId) {
      try {
        await deleteJob(jobId, apiKey);
      } catch (cleanupError: unknown) {
        throw new Error(`${messageOf(error)}\nCloudConvert could not remove the job and uploaded data: ${messageOf(cleanupError)}`);
      }
    }
    throw error;
  }

  if (!jobId) throw new Error('CloudConvert did not return a job ID.');
  try {
    await deleteJob(jobId, apiKey);
    return converted;
  } catch (cleanupError: unknown) {
    return {
      ...converted,
      cleanupWarning: `Conversion succeeded, but CloudConvert could not delete the uploaded job: ${messageOf(cleanupError)}. CloudConvert automatically deletes completed jobs after 24 hours.`,
    };
  }
}
