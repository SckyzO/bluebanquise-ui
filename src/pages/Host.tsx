import { PageHeader } from '@sckyzo/cosmos-react';
import { useParams } from 'react-router';

export function Host() {
  const { name } = useParams();
  return <PageHeader as="h1" title={name ?? ''} />;
}
