import { Schema } from 'mongoose';

export const documentOptions = {
  timestamps: true,
  strict: 'throw',
  bufferCommands: false,
};

export const imageSchema = new Schema({
  url: { type: String, trim: true, required: true },
});

export function referenceTo(model, onCreate = {}) {
  return {
    type: Schema.Types.ObjectId,
    ref: model.modelName,
    required: true,
    validate: {
      async validator(id) {
        const filter = this.isNew ? { _id: id, ...onCreate } : { _id: id };
        return Boolean(await model.exists(filter));
      },
      message: 'A referência aponta para um registo inexistente ou inválido.',
    },
  };
}
