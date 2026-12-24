/** Calls back once, as soon as a part of the element can be seen; the returned function stops waiting. */
export type WhenVisible = (element: HTMLElement, callback: () => void) => () => void;

export const whenVisible: WhenVisible = (element, callback) => {
    if (typeof IntersectionObserver === 'undefined') {
        callback();
        return () => undefined;
    }
    const observer = new IntersectionObserver((entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        observer.disconnect();
        callback();
    });
    observer.observe(element);
    return () => observer.disconnect();
};
