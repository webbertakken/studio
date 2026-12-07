import { Plus } from 'lucide-react'

import { agents, apps, people, spend } from '../data'
import { href, useOption } from '../options'
import { Avatar, Button, SectionHeading } from '../parts'

export const Settings = () => {
  const option = useOption()
  return (
    <div className="settings">
      <nav className="subnav" aria-label="Settings">
        <a href="#team" aria-current="true">
          Team
        </a>
        <a href="#keys">Keys and caps</a>
        <a href="#agents">Agents</a>
        <a href={href(option, 'machines')}>Machines</a>
        <a href={href(option, 'models')}>Models</a>
        <a href="#apps">Apps</a>
      </nav>
      <div className="settings-body">
        <section id="team" aria-labelledby="h-team">
          <SectionHeading id="h-team" action={<Button icon={Plus}>Invite</Button>}>
            Team
          </SectionHeading>
          <ul className="member-list">
            {Object.values(people).map((person) => (
              <li key={person.id} className="member">
                <Avatar person={person} />
                <span className="member-name">{person.name}</span>
                <span className="muted">{person.role}</span>
              </li>
            ))}
            <li className="member member-invited">
              <span className="avatar avatar-small avatar-empty" aria-hidden="true" />
              <span className="member-name">ada@example.com</span>
              <span className="muted">Invited 2 days ago · expires in 5 days</span>
            </li>
          </ul>
        </section>
        <section id="keys" aria-labelledby="h-keys">
          <SectionHeading id="h-keys">Keys and caps</SectionHeading>
          <p className="muted">Hosted runs stop at a provider&rsquo;s monthly cap; they never queue past it.</p>
          <ul className="spend-list">
            {spend.map((entry) => (
              <li key={entry.provider} className="spend" data-state={entry.state}>
                <span className="spend-provider">{entry.provider}</span>
                {entry.state === 'unset' ? (
                  <>
                    <span className="muted spend-words">No key yet; music stays off until one is added.</span>
                    <Button>Add key</Button>
                  </>
                ) : (
                  <>
                    <span
                      className="meter"
                      role="meter"
                      aria-valuemin={0}
                      aria-valuemax={entry.cap}
                      aria-valuenow={entry.used}
                      aria-label={`${entry.provider} spend`}
                    >
                      <span style={{ width: `${(entry.used / entry.cap) * 100}%` }} />
                    </span>
                    <span className="spend-words">
                      ${entry.used.toFixed(2)} of ${entry.cap}
                      {entry.state === 'near' ? ' · nearly at the cap' : ''}
                    </span>
                    <Button variant="quiet">Edit</Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section id="agents" aria-labelledby="h-agents">
          <SectionHeading id="h-agents">Agents</SectionHeading>
          <ul className="member-list">
            {agents.map((agent) => (
              <li key={agent.name} className="member">
                <span className="member-name">{agent.name}</span>
                <span className="muted">
                  for {people[agent.forWhom].name} on {agent.where} · {agent.scopes} · used {agent.lastUsed}
                </span>
                <Button variant="quiet">Revoke</Button>
              </li>
            ))}
          </ul>
        </section>
        <section id="apps" aria-labelledby="h-apps">
          <SectionHeading id="h-apps" action={<Button icon={Plus}>Connect an app</Button>}>
            Apps
          </SectionHeading>
          {apps.map((app) => (
            <div key={app.name} className="app-row">
              <p className="member-name">{app.name}</p>
              <p className="muted">
                {app.status} · {app.entries.length} tools in the menu · {app.delivered} assets sent to {app.destination}
              </p>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}
