import { handleGoogleSheetsFetchRequest } from '../../server/backendCore.ts';
import { readJsonBody, setCorsHeaders, type VercelReq, type VercelRes } from '../_utils.ts';

export default async function handler(req: VercelReq, res: VercelRes) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, statusCode: 'format_error', message: 'Требуется POST-запрос.' });
    return;
  }
  const body = await readJsonBody(req);
  if (body === null) {
    res.status(400).json({ ok: false, statusCode: 'format_error', message: 'Некорректный JSON в теле запроса.' });
    return;
  }
  const out = await handleGoogleSheetsFetchRequest(body);
  res.status(out.status).json(out.payload);
}
