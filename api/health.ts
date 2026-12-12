import { handleHealthRequest } from '../server/backendCore.ts';
import { setCorsHeaders, type VercelReq, type VercelRes } from './_utils.ts';

export default function handler(req: VercelReq, res: VercelRes) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const out = handleHealthRequest();
  res.status(out.status).json(out.payload);
}
