import type { ToolSpec } from 'claude-code'

import { isRecord } from './board-config'
import type { BoardIds } from './board-ids'
import { BOARD_VIEWS } from './board-tool'
import { FINISH_OUTCOMES } from './run-outcome'
import { OPERATION_NAMES } from './ticket-tool'
import { TICKET_KINDS, TICKET_MODES, TICKET_STATUSES } from './tickets'

export const BOARD_TOOL: ToolSpec = {
  name: 'board',
  description:
    'Read the Sidequest board in this project (.sidequest/). A missing or unknown view answers the summary; only an id not on the board is refused. A doing or review ticket nothing here runs reads interrupted, but running in another session while its last agent, from elsewhere, has not returned and its transcript changed under 10m ago, which is all the board sees. Only a file named after its own id is a ticket.',
  inputSchema: {
    type: 'object',
    properties: {
      view: {
        type: 'string',
        enum: [...BOARD_VIEWS],
        description:
          'summary: counts and what is ready. waiting: what waits on the person (needs-you, or hitl once its turn has come: past the inbox, open, not proposed, every blocker done or in review); paste it into your closing report as it is. now: what runs, could start, or the person could do; paste it when they ask, without what follows "For the session, not to paste:". closing: your closing report, to paste. frontier: what an agent can start now. list: a line per ticket or story. ticket: one ticket or story file. routing: models and settings. planning: routing, stories and open tickets at once. diagram: a story\'s path as a Mermaid flowchart for a pull request, to paste.',
      },
      status: {
        type: 'string',
        enum: [...TICKET_STATUSES],
        description: 'For view list: only tickets with this status.',
      },
      of: {
        type: 'string',
        enum: ['tickets', 'stories'],
        description: 'For view list: tickets (the default) or stories.',
      },
      id: {
        type: 'string',
        description: 'For view ticket: the ticket or story, like SQ-12 or ST-3. For view diagram: the story.',
      },
    },
    additionalProperties: false,
  },
  isDeferred: true,
}

const DECISION_ITEM = {
  type: 'object',
  properties: {
    question: { type: 'string', description: 'The question that was settled, in one line.' },
    answer: { type: 'string', description: 'The answer chosen.' },
    decidedBy: {
      type: 'string',
      enum: ['human', 'default'],
      description: 'human (the default) when the person answered, default when the recommended answer stood. A bare yes takes a question only when it was shown alone; on a group one is kept only when their words name its number, share a word with the answer, or are the phrase that takes the round, said whole. Never human for a question the plan did not show them.',
    },
    words: {
      type: 'string',
      description: 'Only when the person decided: their own words, up to 200 characters.',
    },
  },
  required: ['question', 'answer'],
}

export const QUESTION_ITEM = {
  type: 'object',
  properties: {
    question: { type: 'string', description: 'The question, in one line.' },
    recommended: {
      anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
      description: 'Your recommended answer, option A, written the way the code will read; several parts as a list.',
    },
    otherCosts: { type: 'string', description: 'The other answer and what it costs, in one line: option B.' },
    options: {
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'The answer in a few plain words, or as the code will read. Never its letter: the board letters them.' },
              gets: { type: 'string', description: 'What the person gets with it.' },
              costs: { type: 'string', description: 'What it costs them.' },
            },
            required: ['label'],
          },
          { type: 'string' },
        ],
      },
      description: 'In place of otherCosts, every other real answer (B, C and on, at most 25): an object, or "Label: what it gets Costs: what it costs".',
    },
  },
  required: ['question', 'recommended'],
}

const PATH_STEP_ITEM = {
  type: 'object',
  properties: {
    what: { type: 'string', description: 'What happens at this stop, in a few words.' },
    file: { type: 'string', description: 'The file, relative to the project root.' },
    line: { type: 'integer', description: 'The line in that file.' },
    note: { type: 'string', description: 'Optional: what changes here.' },
    changed: { type: 'boolean', description: 'Optional: true when the change touches this stop.' },
    from: {
      type: 'array',
      items: { type: 'integer' },
      description: 'Optional: the stops that lead here, by number, 1 being the first, or as an empty list to another start.',
    },
    when: {
      type: 'string',
      description: 'Optional: the outcome of the stop before that leads here, like refused, yes or no.',
    },
  },
  required: ['what', 'file', 'line'],
}

const EXCERPT_ITEM = {
  type: 'object',
  properties: {
    file: { type: 'string', description: 'The file, relative to the project root.' },
    firstLine: { type: 'integer', description: 'The number of the first line given.' },
    lines: { type: 'string', description: 'The lines as they read today.' },
  },
  required: ['file', 'firstLine', 'lines'],
}

const FOR_YOU_OPTION = {
  type: 'object',
  properties: {
    label: { type: 'string', description: 'The option in a few plain words.' },
    gets: { type: 'string', description: 'What the person gets if they pick it.' },
    costs: { type: 'string', description: 'What it costs them.' },
  },
  required: ['label', 'gets', 'costs'],
}

const FOR_YOU_FIELD = {
  type: 'object',
  description:
    'Ticket that waits on the person: what they are asked, written so someone who was not here can answer it from a phone: no ticket ids, internal names or words this project invented. A change shown before a commit goes in a ```diff fence. Park what cannot be undone, spends money, reaches outside the project, or is taste, product direction, an architectural boundary, the source of truth, a convention with competing precedents or a risky trade-off, even when it could be undone; take only a choice the code leaves one answer for, or a trivial one, and note how to undo it. Patch changes only the parts given.',
  properties: {
    question: {
      type: 'string',
      description: 'One short line that starts with the verb, like "Commit, push and open the pull request?". What it is about goes above it in the chat, why in whyNow.',
    },
    whyNow: { type: 'string', description: 'Why it is asked now and what waits on it.' },
    options: {
      type: 'array',
      items: { anyOf: [FOR_YOU_OPTION, { type: 'string' }] },
      description: 'Each choice: an object, or "Label: what it gets Costs: what it costs".',
    },
    alsoYours: {
      type: 'array',
      items: {
        anyOf: [
          {
            type: 'object',
            properties: {
              what: { type: 'string', description: 'What it is, in a line.' },
              doneByDefault: { type: 'string', description: 'What happens if they say nothing.' },
            },
            required: ['what'],
          },
          { type: 'string' },
        ],
      },
      description: 'Smaller things to tick beside the question, like a review note you did not act on.',
    },
    recommended: { type: 'string', description: 'The option you recommend, by its label, and why in a few words.' },
    ifUnanswered: { type: 'string', description: 'What happens if they never answer.' },
    steps: { type: 'string', description: 'For a task with no decision, in place of options: what to open and what to look for.' },
    sayingYesTo: {
      type: 'object',
      description:
        'Before a commit, a push or a pull request that waits on the person: what they say yes to. Fill changed, checked and hunks once the proof has run, then reviewFound and the outgoing words when the review is back. Send the stored words as they are.',
      properties: {
        changed: { type: 'string', description: 'What changed, a line per area, and the command that shows the whole diff.' },
        checked: { type: 'string', description: 'How it was checked: only what has finished.' },
        hunks: { type: 'string', description: 'The hunks that carry the design, as a diff.' },
        reviewFound: { type: 'string', description: 'What the review found.' },
        commitMessage: { type: 'string', description: 'The commit message as it goes out.' },
        pullRequestTitle: { type: 'string', description: 'The pull request title as it goes out.' },
        pullRequestDescription: { type: 'string', description: 'The pull request description as it goes out.' },
      },
    },
  },
}

export const TICKET_TOOL: ToolSpec = {
  name: 'ticket',
  description:
    'Write to the Sidequest board: a list of operations, run in order. Ids carry this board\'s prefix: tickets like SQ-12, stories like ST-3. An unknown field, a wrong type, an unknown op or id writes nothing: send the whole list again. A write naming an unreadable or damaged file is refused. Taking a ticket out of parked, or out of needs-you unanswered, needs the person\'s word, which is logged. Work to build (not hitl, not a decision or review, not a read-only category) goes to doing only with a Done when, its problem seen failing and no open decision on its plan, and to done only with those and a note since its last start on how it was checked: else the status is left and the reply says the one move. A project with settings.engineeringChecks false keeps only the open decision. When the person says stop, not now, or do something else instead, call stop once; when they drop a ticket, call drop. Set a doing or review ticket aside by moving it to parked. A drop or a move to done also removes the run\'s worktree and branch when safe.',
  inputSchema: {
    type: 'object',
    properties: {
      operations: {
        type: 'array',
        minItems: 1,
        description: 'The operations. A later one can name an id an earlier create made: ids go out in order, like SQ-12 then SQ-13, and ST-3 then ST-4.',
        items: {
          type: 'object',
          properties: {
            op: {
              type: 'string',
              enum: [...OPERATION_NAMES],
              description:
                'create: a ticket (needs title). story: a story (needs title). patch: change the ticket or story named by id; a list replaces the old one (story decisions append) and an empty value removes a field. Ticket fields go with create, Story fields with story. move: set a ticket\'s status, from any status. note: append text to its log. stop: the person stopped the plan; parks the ready and inbox tickets of the story given (clearing its awaitsYes), else the ones this session created; running ones finish. drop: the person dropped the ticket; it stays blocking, and a move brings it back.',
            },
            id: { type: 'string', description: 'For patch, move, note and drop: the ticket, or for patch a story.' },
            title: { type: 'string', description: 'A short name for the work, in the user\'s words.' },
            what: {
              type: 'string',
              description: 'Ticket: the behaviour it makes work, from the user\'s side. No file paths, except on a research ticket, which says where to work and what not to touch.',
            },
            doneWhen: {
              type: 'string',
              description: 'Ticket: a checklist of checks that fail today and pass when done, each one a person can judge. One the person worded starts "In the person\'s words:" and keeps them.',
            },
            problem: {
              type: 'string',
              description: 'Ticket that fixes something reported broken: what should happen and what happens instead. Leave it out for a feature.',
            },
            reproduction: {
              type: 'string',
              description:
                'Ticket with a problem: how it was made to fail here, as run (the command or steps, and what it printed). When it will not fail: "not reproduced:" and what was tried; it then starts only once the person has answered on the ticket.',
            },
            status: {
              type: 'string',
              enum: [...TICKET_STATUSES],
              description: 'For move (required), create (default ready) and patch.',
            },
            kind: {
              type: 'string',
              enum: [...TICKET_KINDS],
              description: 'Ticket: build (the default; finishes into review), decision, research or review.',
            },
            mode: {
              type: 'string',
              enum: [...TICKET_MODES],
              description: 'Ticket: afk (the default) when an agent can finish it alone, hitl when it needs the human and is never dispatched.',
            },
            category: {
              type: 'string',
              description: 'Ticket: the kind of work, which picks the model: a name from the routing view, by default read-code, small-edit, implement (the default), architecture, debug, investigate, review, ui or untrusted-code. The routing view says when to pick each. An earlier name (explore, research, quick, build, hard, outside-code) is stored as its current one.',
            },
            story: {
              type: 'string',
              description: 'Ticket: its story. For stop: the stopped plan\'s story; give it after a resume or reload, which forgets what this session created.',
            },
            branch: {
              type: 'string',
              description: 'Ticket: the git branch the work is on, by default the one checked out. Where a run commits goes in the delivery of start.',
            },
            issue: {
              type: 'string',
              description: 'Ticket: the tracker key, like PAY-41. create takes it from the start of the title, or the branch name for that branch\'s own build work.',
            },
            pullRequest: { type: 'string', description: 'Ticket: the pull request that carries the work, an address or #130. Set it when you open one.' },
            startedBy: {
              type: 'string',
              description: 'Leave it out: work the person asked for is theirs. session only for work their latest message did not ask for, and tell them first.',
            },
            blockedBy: {
              type: 'array',
              items: { type: 'string' },
              description: 'Ticket: ids that must be done before it starts. One not on this board is kept and holds it out of the ready list.',
            },
            uses: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Ticket: names from settings.shared in .sidequest/board.json (a running stack, a database, a port) it holds for its whole run, so tickets that use one take turns; not for work that only reads and edits. When the person says a shared thing is busy, file a hitl ticket in doing that uses it, and move it to done once it is free.',
            },
            decisions: {
              type: 'array',
              description:
                'Ticket: the story decision ids its brief carries, like ["D-2"]; none carries them all. Story: decisions to append. A decision whose question reads the same as an open question (ignoring case, spacing and a closing question mark, full stop or exclamation mark) takes that question off the list in the same write. One decision takes off one question. The picks and words the person sent from the board for the questions still open are kept. Questions written in the same call replace the list and clear the picks the person sent for it. In a turn whose words are only a bare or vague yes, decisions on a plan showing several questions are not recorded and the round stays; words that take the round\'s recommended answers record them as the person\'s.',
              items: { anyOf: [{ type: 'string' }, DECISION_ITEM] },
            },
            destination: { type: 'string', description: 'Story: what is true for the user when it is done.' },
            inShort: {
              type: 'string',
              description: 'Story: the short version, about 200 words: their goal and one example of done they can check, the actual problem, the weakest assumption in the request, and the options by letter with the one you recommend. A finding that is itself one of the decisions is left out: the decision says it.',
            },
            outOfScope: { type: 'string', description: 'Story: what it will not do.' },
            handOver: {
              type: 'string',
              description: 'Story: what was agreed, under the headings Goal, Needs first, Risks, Slices, Open questions, Links.',
            },
            analysis: {
              type: 'string',
              description:
                'Story: the plan the person reads: what is asked, how it works today, what surprised you, then Options lettered A, B, C as in inShort. Under ### Engineering choices, a line each: what it reuses, where each rule lives, what code checks and where a person or model judges. Under ### Canvas, only where relationships carry the decision or a picture is asked for, the list lines Parts: (each part and what it owns, separated by ;), Relations: (each as a -> b: what passes and when, separated by ;), Conflict:, Failure:, then Example, Evidence, Data, Permissions, Tradeoff, Unknown, Rollback, each left out when it has nothing to say. Never before and after steps. Questions, path and code have their own fields. No tables or typed drawings: the pane is narrow.',
            },
            path: {
              type: 'array',
              items: PATH_STEP_ITEM,
              description:
                'Story: the stops the change runs through, in reading order, each following the one above. Write it the way the code branches: where it refuses or accepts, where it asks and the answer is yes or no, where two callers meet. Write each branch whole, and give from to the first stop of a later branch (the stop it splits from), to a join (each stop that leads in) and as an empty list to a second caller. Give the first stop of each outcome when, the words on its arrow (refused, yes, no). With none of this, write a short chain and expect no pull request diagram. Drawn side by side where the pane is wide, else in one column.',
            },
            excerpts: { type: 'array', items: EXCERPT_ITEM, description: 'Story: the code that matters as it reads today, about a dozen lines each.' },
            questions: {
              type: 'array',
              items: QUESTION_ITEM,
              description: 'Story: the decisions that wait on the person, this round: one coherent topic, questions that share context and can each be answered without the others, each starting with its topic in a word or two; one whose answer could change another goes alone and first. After each reply write the round again: drop what it made pointless, rewrite what it changed, add what it opened. An answered one goes in decisions, and so does a trivial choice or one the code leaves one answer for. One left unanswered stays here.',
            },
            awaitsYes: {
              type: 'boolean',
              description: "Story: true in the playback call that files the plan's tickets, keeping them proposed; false on the person's yes, asked on its own after the questions. On a plan that had a question open earlier in the turn, or still has one, false is not written and no agreement is recorded.",
            },
            forYou: FOR_YOU_FIELD,
            text: {
              type: 'string',
              description:
                'For note: one log line. The board reads settled: (closes what a finish left open), read: (a recorded return was read), review pass: and review skipped:, and for a fixed problem reproduction passes: or tested, not seen working:. Done needs a note since the last start on how it was checked, like checked: or verify pass:.',
            },
          },
          required: ['op'],
        },
      },
    },
    required: ['operations'],
    additionalProperties: false,
  },
  isDeferred: true,
}

export const START_TOOL: ToolSpec = {
  name: 'start',
  description:
    'Start a ticket: marks it doing and returns the exact Agent call to make next. Refused: a hitl ticket, a ticket whose story has awaitsYes true, an id not on the board, a ticket that waits on the person unanswered in a turn that is not theirs, and work to build with no Done when, with a problem nobody saw fail, or under a plan with an open decision (with settings.engineeringChecks false, only the open decision): the answer names the one move. One that uses a shared thing another doing ticket holds starts only with alongside. Anything else starts, with a note when something is off.',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'The ticket to start, like SQ-12. Pick one from the frontier view.' },
      delivery: {
        type: 'string',
        description: 'Optional. A rule you were handed on where this run\'s commits go (no branch, no pull request; not the checkpoints question), in your own words.',
      },
      alongside: {
        type: 'boolean',
        description: 'Optional. true starts it although another doing ticket holds a shared thing it uses: only on the person\'s word, or when the runs cannot collide.',
      },
      nobodyHere: {
        type: 'boolean',
        description: 'Optional. true when nobody is here to answer where builds run: it runs in this checkout and nothing is written.',
      },
      forWave: {
        type: 'boolean',
        description: 'Optional. true in a wave: the answer is the wave entry and the review route as JSON lines to pass on as they are.',
      },
      stepUp: {
        type: 'boolean',
        description:
          'Optional, a last resort. true runs this one start on the next heavier tier than its route (light, standard, deep, top): a better model or more effort, the ticket keeping its kind. Only after a run came back unfinished, or a first review, verify or ci fail, whose findings say the work was beyond its tier. With no heavier tier to step to it is not started.',
      },
    },
    required: ['id'],
    additionalProperties: false,
  },
  isDeferred: true,
}

export const FINISH_TOOL: ToolSpec = {
  name: 'finish',
  description:
    'Record what a routed agent returned, each time one returns, rather than editing the ticket file. Logs the result and moves the ticket: done to review for a build ticket, else to done; needs-you and failed to needs-you, so a failed run waits for the person. Copy the fields as the agent reported them. Only an id not on the board is refused.',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'The ticket the agent worked on.' },
      outcome: {
        type: 'string',
        enum: [...FINISH_OUTCOMES],
        description: 'done when the work is finished, needs-you when it needs a decision only the human can take, failed when the agent could not do it.',
      },
      result: { type: 'string', description: 'What is now true, in one or two sentences.' },
      checked: { type: 'string', description: 'The exact command the agent ran and its exit code, or "not checked" and why.' },
      uncertain: { type: 'string', description: 'What the agent assumed, skipped or could not verify. Leave out when it reported nothing.' },
      needs: { type: 'string', description: 'The decision or action only the human can take, or "nothing".' },
      branch: { type: 'string', description: 'The branch holding the agent\'s commits. A local branch of one name becomes the ticket\'s branch; worktree-agent-* and worktree-sidequest-* do not.' },
      commits: { type: 'integer', description: 'How many commits the agent made on it.' },
      changedFiles: { type: 'array', items: { type: 'string' }, description: 'The paths the agent changed.' },
    },
    required: ['id'],
    additionalProperties: false,
  },
  isDeferred: true,
}

export const SIDEQUEST_TOOLS: readonly ToolSpec[] = [BOARD_TOOL, TICKET_TOOL, START_TOOL, FINISH_TOOL]

// The specs are written with the ids of a board from before prefixes, and each session registers them with its own
// board's, so an example never shows the model letters this board does not use.
const describedOn = (text: string, ids: BoardIds): string =>
  text.replace(/\bSQ-(\d+)\b/g, `${ids.ticketPrefix}$1`).replace(/\bST-(\d+)\b/g, `${ids.storyPrefix}$1`)

const schemaValueOn = (value: unknown, ids: BoardIds): unknown => {
  if (typeof value === 'string') return describedOn(value, ids)
  if (Array.isArray(value)) return value.map(item => schemaValueOn(item, ids))

  return isRecord(value) ? schemaOn(value, ids) : value
}

const schemaOn = (schema: Record<string, unknown>, ids: BoardIds): Record<string, unknown> =>
  Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, schemaValueOn(value, ids)]))

const toolOnBoard = (tool: ToolSpec, ids: BoardIds): ToolSpec => ({
  ...tool,
  description: describedOn(tool.description, ids),
  ...(tool.inputSchema === undefined ? {} : { inputSchema: schemaOn(tool.inputSchema, ids) }),
})

export const sidequestToolsOn = (ids: BoardIds): ToolSpec[] => SIDEQUEST_TOOLS.map(tool => toolOnBoard(tool, ids))
