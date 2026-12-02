import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type NoteListDocument = HydratedDocument<NoteList>;

@Schema({ timestamps: true })
export class NoteList {
  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true })
  color: string;

  @Prop({ default: 0 })
  position: number;
}

export const NoteListSchema = SchemaFactory.createForClass(NoteList);
