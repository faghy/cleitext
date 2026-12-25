import { defineBlock, definePlugin } from '@cleitext/plugin-sdk';

/** One item of a loop: the date badge of the chosen entry, drawn by the core. */
export default definePlugin({
  setup(ctx) {
    ctx.blocks.register(
      defineBlock<{ entry?: string }, string>({
        type: 'loop-kit/item',
        title: { en: 'Loop item', it: 'Voce di un loop' },
        attributes: [{ name: 'entry', type: 'text', label: 'Entry' }],
        load: async (attrs, context) =>
          attrs.entry && context.renderBlocks
            ? context.renderBlocks(
                [{ id: 'item-badge', type: 'darcalend/date-badge', v: 1, attrs: {} }],
                { entry: { id: attrs.entry } },
              )
            : '',
        render: ({ data }) => (
          <div className="loop-kit-item" dangerouslySetInnerHTML={{ __html: data }} />
        ),
      }),
    );
  },
});
