import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="card stack-lg" role="alert">
      <p className="eyebrow">404</p>
      <h1>Page not found</h1>
      <p className="muted">The page you requested does not exist in this app.</p>
      <div>
        <Link className="btn btn-primary" to="/">
          Go back home
        </Link>
      </div>
    </div>
  );
}
