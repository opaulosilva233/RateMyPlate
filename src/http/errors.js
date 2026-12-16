export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function notFound(_request, _response, next) {
  next(new HttpError(404, 'NOT_FOUND', 'Rota inexistente.'));
}

export function handleError(error, _request, response, next) {
  if (response.headersSent) return next(error);

  if (error instanceof HttpError) {
    return response.status(error.status).json({
      error: { code: error.code, message: error.message, fields: error.fields },
    });
  }
  if (error.type === 'entity.parse.failed' || error.name === 'CastError') {
    return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Pedido inválido.' } });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Pedido demasiado grande.' } });
  }
  if (error.status === 415) {
    return response.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Formato ou codificação não suportados.' } });
  }
  if (error instanceof URIError) {
    return response.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Endereço inválido.' } });
  }
  if (error.name === 'ValidationError' || error.name === 'StrictModeError') {
    return response.status(422).json({
      error: { code: 'VALIDATION_ERROR', message: 'Verifica os campos do pedido.', fields: Object.keys(error.errors ?? {}) },
    });
  }
  if (error.code === 11000) {
    return response.status(409).json({ error: { code: 'CONFLICT', message: 'Já existe um registo com estes dados.' } });
  }

  console.error('Erro ao processar o pedido:', error.name);
  return response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Erro interno.' } });
}
