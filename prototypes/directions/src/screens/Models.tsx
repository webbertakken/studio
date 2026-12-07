import { roles } from '../data'
import { Button } from '../parts'

export const Models = () => (
  <div className="models">
    <p className="lede">Each job has one default model; makers can change it per run. Local models are free and run on the team machines.</p>
    <ul className="role-list">
      {roles.map((role, index) => {
        const chosen = role.models.find((model) => model.isDefault)
        const others = role.models.filter((model) => !model.isDefault)
        return (
          <li key={role.role} className="role">
            <div className="role-head">
              <div>
                <h2>{role.role}</h2>
                <p className="muted">{role.purpose}</p>
              </div>
              {chosen ? (
                <p className="role-default">
                  <span className="muted role-default-label">Default</span>
                  <span className="role-model">{chosen.name}</span>
                  <span className="muted">
                    {chosen.price} · {chosen.speed} · needs {chosen.needs}
                  </span>
                </p>
              ) : null}
            </div>
            {others.length ? (
              <details className="role-more" open={index === 0}>
                <summary>
                  {others.length} other {others.length === 1 ? 'model' : 'models'}
                </summary>
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col">Where</th>
                      <th scope="col">Price</th>
                      <th scope="col">Speed</th>
                      <th scope="col">Good for</th>
                      <th scope="col">
                        <span className="visually-hidden">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {others.map((model) => (
                      <tr key={model.name}>
                        <th scope="row">{model.name}</th>
                        <td>{model.where === 'local' ? `Team GPUs, ${model.needs}` : model.provider}</td>
                        <td>{model.price}</td>
                        <td>{model.speed}</td>
                        <td>{model.note}</td>
                        <td>
                          <Button variant="quiet">Make default</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            ) : null}
          </li>
        )
      })}
    </ul>
  </div>
)
