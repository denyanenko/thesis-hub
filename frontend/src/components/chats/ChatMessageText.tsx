import { Fragment, memo, useMemo } from 'react';
import { tokenizeLinks } from '../../utils/linkify';

interface ChatMessageTextProps {
    content: string;
}

/**
 * Відображає текст повідомлення чату з клікабельними URL та email-посиланнями.
 */
const ChatMessageText = memo(function ChatMessageText({ content }: ChatMessageTextProps) {
    const segments = useMemo(() => tokenizeLinks(content), [content]);

    return (
        <>
            {segments.map((segment, index) => {
                if (segment.type === 'text') {
                    return <Fragment key={index}>{segment.value}</Fragment>;
                }

                if (segment.kind === 'email') {
                    return (
                        <a key={index} href={segment.href} className="chat-message-link">
                            {segment.text}
                        </a>
                    );
                }

                return (
                    <a
                        key={index}
                        href={segment.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="chat-message-link"
                    >
                        {segment.text}
                    </a>
                );
            })}
        </>
    );
});

export default ChatMessageText;
