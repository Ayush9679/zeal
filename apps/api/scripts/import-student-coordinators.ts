import 'dotenv/config';
import ExcelJS from 'exceljs';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPrisma } from '../src/config/database.js';
import {
  matchWorkbookEvent,
  parseStudentCoordinators,
  type WorkbookEvent,
} from '../src/studentCoordinatorImport.js';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const apply = args.includes('--apply');
const file = arg('--file') ?? process.env.STUDENT_COORDINATORS_WORKBOOK;
if (!file)
  throw new Error(
    'Pass --file <workbook.xlsx> or set STUDENT_COORDINATORS_WORKBOOK.',
  );
const workbookPath = resolve(file);
if (!existsSync(workbookPath))
  throw new Error(`Workbook not found: ${workbookPath}`);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
const database = new URL(databaseUrl);
const databaseName = decodeURIComponent(
  database.pathname.replace(/^\//, '').split('/')[0] ?? '',
);
const hostLabel = `${database.hostname}:${database.port || '5432'}/${databaseName}`;
if (apply) {
  const requestedDatabase = arg('--database');
  const backup = arg('--backup');
  if (!requestedDatabase || requestedDatabase !== databaseName)
    throw new Error(
      `Refusing import: pass --database ${databaseName} to confirm the configured target (${hostLabel}).`,
    );
  if (!backup || !existsSync(resolve(backup)))
    throw new Error(
      'Refusing import: pass --backup <existing-backup-file> after backing up this database.',
    );
}

const departments = ['MBA', 'B. Tech', 'BCA', 'BBA & B. Com', 'B.AB. Ed'];
const xlsx = new ExcelJS.Workbook();
await xlsx.xlsx.readFile(workbookPath);
const missingSheets = departments.filter((name) => !xlsx.getWorksheet(name));
if (missingSheets.length)
  throw new Error(`Missing required worksheet(s): ${missingSheets.join(', ')}`);

const sources: Array<
  WorkbookEvent & {
    contacts: ReturnType<typeof parseStudentCoordinators>;
    sheet: string;
    row: number;
  }
> = [];
const rowIssues: string[] = [];
for (const sheetName of departments) {
  const sheet = xlsx.getWorksheet(sheetName)!;
  let headerRow = 0;
  let columns: { name?: number; unique?: number; contacts?: number } = {};
  sheet.eachRow((row, rowNumber) => {
    const values = row.values as unknown[];
    const locate = (header: string) =>
      values.findIndex(
        (value) =>
          String(value ?? '')
            .trim()
            .toLocaleLowerCase() === header.toLocaleLowerCase(),
      );
    const name = locate('Name of Event');
    const unique = locate('Unique Name for Event');
    const contacts = locate('Name of Student Coordinator with phone number');
    if (name >= 0 && unique >= 0 && contacts >= 0) {
      headerRow = rowNumber;
      columns = { name, unique, contacts };
    }
  });
  if (
    !headerRow ||
    columns.name === undefined ||
    columns.unique === undefined ||
    columns.contacts === undefined
  )
    throw new Error(
      `Could not locate the event and student coordinator headers in ${sheetName}.`,
    );
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const name = String(row.getCell(columns.name!).text ?? '').trim();
    const uniqueName = String(row.getCell(columns.unique!).text ?? '').trim();
    const contactText = String(
      row.getCell(columns.contacts!).text ?? '',
    ).trim();
    if (!name && !uniqueName && !contactText) return;
    if (!name || !uniqueName) {
      rowIssues.push(
        `${sheetName} row ${rowNumber}: missing event name or unique event name`,
      );
      return;
    }
    const contacts = parseStudentCoordinators(contactText);
    if (!contacts.length)
      rowIssues.push(
        `${sheetName} row ${rowNumber} (${name}): no parseable coordinator phone entries`,
      );
    sources.push({
      departmentName: sheetName,
      eventName: name,
      uniqueName,
      contacts,
      sheet: sheetName,
      row: rowNumber,
    });
  });
}

const db = getPrisma();
try {
  const events = await db.event.findMany({
    select: {
      id: true,
      name: true,
      festivalName: true,
      department: { select: { name: true } },
    },
  });
  const matchables = events.map((event) => ({
    id: event.id,
    name: event.name,
    festivalName: event.festivalName,
    departmentName: event.department.name,
  }));
  const report = sources.map((source) => ({
    source,
    event: matchWorkbookEvent(source, matchables),
  }));
  const matched = report.filter((row) => row.event);
  const unmatched = report.filter((row) => !row.event);
  const allContacts = sources.flatMap((source) =>
    source.contacts.map((contact) => ({ source, contact })),
  );
  const importableContacts = matched.flatMap(({ source, event }) =>
    source.contacts.map((contact, displayOrder) => ({
      source,
      event: event!,
      contact,
      displayOrder,
    })),
  );
  const invalid = allContacts.filter((row) => !row.contact.phoneNormalized);
  console.log(
    JSON.stringify(
      {
        mode: apply ? 'apply' : 'dry-run',
        targetDatabase: hostLabel,
        workbook: workbookPath,
        worksheetsProcessed: departments.length,
        eventRowsProcessed: sources.length,
        matchedEvents: matched.length,
        unmatchedEvents: unmatched.map(({ source }) => ({
          department: source.departmentName,
          event: source.eventName,
          uniqueName: source.uniqueName,
          worksheetRow: source.row,
        })),
        coordinatorRecordsParsed: allContacts.length,
        coordinatorRecordsMatched: importableContacts.length,
        invalidPhones: invalid.map(({ source, contact }) => ({
          department: source.departmentName,
          event: source.eventName,
          coordinator: contact.name,
          digits: contact.phoneRaw,
        })),
        rowIssues,
        departmentCounts: Object.fromEntries(
          departments.map((department) => [
            department,
            allContacts.filter(
              (row) => row.source.departmentName === department,
            ).length,
          ]),
        ),
        matchedDepartmentCounts: Object.fromEntries(
          departments.map((department) => [
            department,
            importableContacts.filter(
              (row) => row.source.departmentName === department,
            ).length,
          ]),
        ),
      },
      null,
      2,
    ),
  );
  if (!apply) {
    console.log(
      'Dry run only; database rows were not changed. To import, create and verify a backup, then pass --apply --database <database-name> --backup <backup-file>.',
    );
    process.exitCode = unmatched.length || rowIssues.length ? 2 : 0;
  } else {
    let inserted = 0;
    let duplicates = 0;
    for (const row of matched) {
      const records = row.source.contacts.map((contact, displayOrder) => ({
        eventId: row.event!.id,
        name: contact.name,
        phoneRaw: contact.phoneRaw,
        phoneNormalized: contact.phoneNormalized,
        contactStatus: contact.contactStatus,
        displayOrder,
      }));
      if (!records.length) continue;
      const result = await db.eventStudentCoordinator.createMany({
        data: records,
        skipDuplicates: true,
      });
      inserted += result.count;
      duplicates += records.length - result.count;
    }
    console.log(
      JSON.stringify(
        { importCompleted: true, inserted, duplicatesPrevented: duplicates },
        null,
        2,
      ),
    );
  }
} finally {
  await db.$disconnect();
}
