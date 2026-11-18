import { integer, text, sqliteTable, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
const id = () => integer('id').primaryKey({autoIncrement:true});
export const users = sqliteTable('users', {
  id:id(), name:text('name').notNull(), email:text('email').notNull(), password:text('password').notNull(), salt:text('salt').notNull(), role:text('role').notNull(), blocked:integer('blocked').notNull().default(0), created:integer('created').notNull()
},t=>[uniqueIndex('users_name').on(sql`${t.name} COLLATE NOCASE`),uniqueIndex('users_email').on(t.email)]);
export const sessions=sqliteTable('sessions',{token:text('token').primaryKey(),user_id:integer('user_id').notNull().references(()=>users.id),expires:integer('expires').notNull()});
export const attempts=sqliteTable('attempts',{bucket:text('bucket').primaryKey(),total:integer('total').notNull(),expires:integer('expires').notNull()});
export const issues=sqliteTable('issues',{id:id(),ref:text('ref').notNull().unique(),title:text('title').notNull(),description:text('description').notNull(),priority:text('priority').notNull(),area:text('area').notNull(),status:text('status').notNull(),reporter_id:integer('reporter_id').notNull().references(()=>users.id),created:integer('created').notNull(),updated:integer('updated').notNull(),version:integer('version').notNull()});
export const events=sqliteTable('events',{id:id(),issue_id:integer('issue_id').notNull().references(()=>issues.id),actor_id:integer('actor_id').notNull().references(()=>users.id),status:text('status').notNull(),comment:text('comment'),created:integer('created').notNull(),version:integer('version').notNull()});
export const files=sqliteTable('files',{id:text('id').primaryKey(),issue_id:integer('issue_id').notNull().references(()=>issues.id),name:text('name').notNull(),type:text('type').notNull(),size:integer('size').notNull()});
