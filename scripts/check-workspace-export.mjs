import { readFile } from 'node:fs/promises'

// Input is an authorized, offline JSON export of the browser workspace.
// The optional second input contains only the exported IndexedDB object keys.
const [workspaceFile, attachmentKeysFile] = process.argv.slice(2)

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    throw new Error('Could not read the ' + label + ' as JSON.')
  }
}

function uniqueIndex(rows, field) {
  const values = rows.map(row => row[field])
  const keys = new Set(values.filter(value => typeof value === 'string' && value.trim()))
  return { keys, invalidOrDuplicate: values.length - keys.size }
}

async function check() {
  if (!workspaceFile) throw new Error('Usage: node scripts/check-workspace-export.mjs workspace.json [attachment-keys.json]')
  const workspace = await readJson(workspaceFile, 'workspace export')
  const collections = [
    'profiles', 'departments', 'ticket_categories', 'tickets', 'ticket_assignments',
    'ticket_status_history', 'ticket_resolutions', 'ticket_comments', 'ticket_attachments',
    'notifications', 'activity_logs',
  ]
  for (const name of [...collections, 'teamGroups']) {
    const rows = workspace?.[name]
    if (name === 'teamGroups' && rows === undefined) continue
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error('Invalid workspace collection ' + name + '.')
    }
  }
  const indexes = Object.fromEntries(collections.map(name => [name, uniqueIndex(workspace[name], 'id')]))
  const groups = workspace.teamGroups ?? []
  const assignments = row => Array.isArray(row.assignees)
    ? row.assignees.map(person => person?.id) : row.assignee_id ? [row.assignee_id] : []
  const ticketChildren = [...collections.slice(4, 10)]
  const findings = {
    invalidOrDuplicateIds: Object.fromEntries(collections.map(name => [name, indexes[name].invalidOrDuplicate])),
    invalidOrDuplicateSpaceIds: uniqueIndex(groups, 'id').invalidOrDuplicate,
    invalidOrDuplicateTicketNumbers: uniqueIndex(workspace.tickets, 'number').invalidOrDuplicate,
    ticketsWithoutAssignees: workspace.tickets.filter(ticket => !assignments(ticket).length).length,
    ticketsWithUnknownAssignees: workspace.tickets.filter(ticket =>
      assignments(ticket).some(id => !indexes.profiles.keys.has(id))).length,
    ticketsWithMissingSpace: workspace.tickets.filter(ticket =>
      (ticket.kind === 'group' || ticket.space_id) && !groups.some(group => group.id === ticket.space_id)).length,
    ticketsWithInvalidList: workspace.tickets.filter(ticket => ticket.space_list_id && !groups.some(group =>
      group.id === ticket.space_id && Array.isArray(group.lists) && group.lists.some(list => list?.id === ticket.space_list_id))).length,
    spacesWithInvalidMembership: groups.filter(group => !Array.isArray(group.memberIds) ||
      new Set(group.memberIds).size !== group.memberIds.length ||
      group.memberIds.some(id => !indexes.profiles.keys.has(id))).length,
    orphanedTicketChildren: Object.fromEntries(ticketChildren.map(name => [name,
      workspace[name].filter(row => !indexes.tickets.keys.has(row.ticket_id)).length])),
    invalidOrDuplicateAttachmentPaths: uniqueIndex(workspace.ticket_attachments, 'object_path').invalidOrDuplicate,
  }
  const paths = uniqueIndex(workspace.ticket_attachments, 'object_path').keys
  let fileInventory = { checked: false }
  if (attachmentKeysFile) {
    const keys = await readJson(attachmentKeysFile, 'attachment key export')
    if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) {
      throw new Error('The attachment key export must contain a JSON array of object keys.')
    }
    const observed = new Set(keys)
    fileInventory = {
      checked: true,
      metadataWithoutBlobKey: [...paths].filter(path => !observed.has(path)).length,
      blobKeysWithoutMetadata: [...observed].filter(path => !paths.has(path)).length,
    }
  }
  console.log(JSON.stringify({
    counts: Object.fromEntries(collections.map(name => [name, workspace[name].length])),
    spaces: groups.length,
    hasExplicitSpaceCollection: Array.isArray(workspace.teamGroups),
    findings,
    fileInventory,
  }, null, 2))
  const hasFindings = Object.values(findings).some(value =>
    typeof value === 'number' ? value > 0 : Object.values(value).some(count => count > 0))
  if (hasFindings || fileInventory.metadataWithoutBlobKey || fileInventory.blobKeysWithoutMetadata) process.exitCode = 1
}

check().catch(error => {
  console.error(error.message)
  process.exitCode = 2
})
