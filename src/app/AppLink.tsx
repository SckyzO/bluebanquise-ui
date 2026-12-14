import type { LinkComponentProps } from '@sckyzo/cosmos-react';
import { Link } from 'react-router';

// Hands on every prop (`ref`, `className`, `onClick`, `aria-*`), as the Cosmos routing guide asks.
export const AppLink = ({ href, ...props }: LinkComponentProps) => <Link to={href} {...props} />;
